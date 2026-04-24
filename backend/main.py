import json
import re
import uuid
from pathlib import Path

import psycopg2
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from agent import map_rule, generate_sql
from db import get_backend_conn
from metadata import generate_metadata, list_schemas

app = FastAPI(title="Rule Execution API")


def _to_list(val):
    """Normalise a psycopg2 TEXT[] value to a plain Python list.

    psycopg2 usually returns TEXT[] as a Python list, but on some driver
    versions it comes back as the raw Postgres literal string e.g. '{val1,val2}'.
    """
    if val is None:
        return None
    if isinstance(val, list):
        return val
    if isinstance(val, str):
        # Strip surrounding braces and split: '{a,b,c}' -> ['a', 'b', 'c']
        return [v.strip().strip('"') for v in val.strip("{}").split(",") if v.strip()]
    return list(val)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

METADATA_OUTPUT_DIR = Path(__file__).parent.parent / "metadata_output"
METADATA_OUTPUT_DIR.mkdir(exist_ok=True)


# ── Request models ────────────────────────────────────────────

class DBCredentials(BaseModel):
    host: str
    port: int = 5432
    dbname: str
    user: str
    password: str


class MetadataRequest(BaseModel):
    credentials: DBCredentials
    schema_name: str


class MapRuleRequest(BaseModel):
    rule_id: str
    dataset_id: str


class SaveMappingRequest(BaseModel):
    rule_id: str
    dataset_id: str
    mapped_fields: list[dict]
    primary_table: str
    is_user_edited: bool = False
    generated_sql: str | None = None


class GenerateSqlRequest(BaseModel):
    rule_id: str
    dataset_id: str
    mapped_fields: list[dict]
    primary_table: str


class ExecuteRuleRequest(BaseModel):
    rule_id: str
    dataset_id: str


# ── Phase 1: connection & metadata ───────────────────────────

@app.post("/connect")
def connect(creds: DBCredentials):
    """Test connection and return available schemas."""
    try:
        schemas = list_schemas(creds.model_dump())
        return {"status": "connected", "schemas": schemas}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/metadata")
def get_metadata(req: MetadataRequest):
    """Generate schema metadata, save as <dataset_id>.json, register in DB."""
    try:
        metadata = generate_metadata(req.credentials.model_dump(), req.schema_name)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    dataset_id = str(uuid.uuid4())
    output_file = METADATA_OUTPUT_DIR / f"{dataset_id}.json"

    with open(output_file, "w") as f:
        json.dump(metadata, f, indent=2)

    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            INSERT INTO datasets.datasets
                (dataset_id, schema_name, db_host, db_name, db_port, db_user, db_password,
                 table_count, metadata_file, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, NOW())
            """,
            (
                dataset_id,
                req.schema_name,
                req.credentials.host,
                req.credentials.dbname,
                req.credentials.port,
                req.credentials.user,
                req.credentials.password,
                len(metadata["tables"]),
                str(output_file),
            ),
        )
        for table_name in metadata["tables"]:
            cur.execute(
                "INSERT INTO datasets.dataset_tables (table_id, dataset_id, table_name) VALUES (%s, %s, %s)",
                (str(uuid.uuid4()), dataset_id, table_name),
            )
        conn.commit()
    except Exception as e:
        conn.rollback()
        output_file.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail=f"DB write failed: {e}")
    finally:
        cur.close()
        conn.close()

    return {
        "status": "ok",
        "dataset_id": dataset_id,
        "schema": req.schema_name,
        "table_count": len(metadata["tables"]),
    }


# ── Phase 2: datasets list ────────────────────────────────────

@app.get("/datasets")
def get_datasets():
    """Return all registered datasets (schemas whose metadata was extracted)."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT dataset_id, schema_name, db_host, db_name, db_port, table_count, created_at
            FROM datasets.datasets
            ORDER BY created_at DESC
            """
        )
        rows = cur.fetchall()
    finally:
        cur.close()
        conn.close()

    return [
        {
            "dataset_id": str(r[0]),
            "schema_name": r[1],
            "db_host": r[2],
            "db_name": r[3],
            "db_port": r[4],
            "table_count": r[5],
            "created_at": r[6].isoformat(),
        }
        for r in rows
    ]


# ── Phase 2: controls + rules ─────────────────────────────────

@app.get("/controls")
def get_controls():
    """Return all controls with their nested rules."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT control_id, control_name, control_description FROM rules.controls ORDER BY control_id"
        )
        controls = {r[0]: {"control_id": r[0], "control_name": r[1], "control_description": r[2], "rules": []} for r in cur.fetchall()}

        cur.execute(
            """
            SELECT r.rule_id, r.control_id, r.rule_description,
                   r.inferred_data_source, r.inferred_applicable_fields, r.permitted_values,
                   m.mapping_id, m.mapped_fields, m.primary_table, m.is_user_edited, m.dataset_id,
                   m.generated_sql
            FROM rules.rules r
            LEFT JOIN LATERAL (
                SELECT mapping_id, mapped_fields, primary_table, is_user_edited, dataset_id,
                       generated_sql
                FROM mappings.rule_mappings
                WHERE rule_id = r.rule_id
                ORDER BY updated_at DESC
                LIMIT 1
            ) m ON TRUE
            ORDER BY r.rule_id
            """
        )
        for row in cur.fetchall():
            rule = {
                "rule_id": row[0],
                "rule_description": row[2],
                "inferred_data_source": row[3],
                "inferred_applicable_fields": _to_list(row[4]),
                "permitted_values": _to_list(row[5]),
                "mapping": None,
            }
            if row[6]:  # mapping_id exists
                rule["mapping"] = {
                    "mapping_id": str(row[6]),
                    "mapped_fields": row[7],
                    "primary_table": row[8],
                    "is_user_edited": row[9],
                    "dataset_id": str(row[10]),
                    "generated_sql": row[11],
                }
            if row[1] in controls:
                controls[row[1]]["rules"].append(rule)
    finally:
        cur.close()
        conn.close()

    return list(controls.values())


# ── Phase 2: mapping agent ────────────────────────────────────

@app.post("/map-rule")
def map_rule_endpoint(req: MapRuleRequest):
    """Run the mapping agent for one rule against a chosen dataset."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT rule_description, inferred_data_source, inferred_applicable_fields, permitted_values
            FROM rules.rules WHERE rule_id = %s
            """,
            (req.rule_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Rule {req.rule_id} not found")
        rule_description, inferred_data_source, inferred_applicable_fields, permitted_values = row

        cur.execute(
            "SELECT metadata_file FROM datasets.datasets WHERE dataset_id = %s",
            (req.dataset_id,),
        )
        ds_row = cur.fetchone()
        if not ds_row:
            raise HTTPException(status_code=404, detail=f"Dataset {req.dataset_id} not found")
        metadata_file = ds_row[0]
    finally:
        cur.close()
        conn.close()

    try:
        with open(metadata_file) as f:
            metadata = json.load(f)
    except FileNotFoundError:
        raise HTTPException(status_code=500, detail="Metadata file not found on disk")

    try:
        result = map_rule(
            metadata=metadata,
            rule_description=rule_description,
            inferred_data_source=inferred_data_source,
            inferred_applicable_fields=inferred_applicable_fields,
            permitted_values=permitted_values,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Agent error: {e}")

    return result


@app.get("/dataset-schema/{dataset_id}")
def get_dataset_schema(dataset_id: str):
    """Return table→columns map for a dataset (for manual field tagging)."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT metadata_file FROM datasets.datasets WHERE dataset_id = %s",
            (dataset_id,),
        )
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail=f"Dataset {dataset_id} not found")
        metadata_file = row[0]
    finally:
        cur.close()
        conn.close()

    try:
        with open(metadata_file) as f:
            metadata = json.load(f)
    except FileNotFoundError:
        raise HTTPException(status_code=500, detail="Metadata file not found on disk")

    return {
        table: list(info["columns"].keys())
        for table, info in metadata["tables"].items()
    }


@app.post("/generate-sql")
def generate_sql_endpoint(req: GenerateSqlRequest):
    """Run the SQL-generation agent for a confirmed mapping."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            "SELECT metadata_file FROM datasets.datasets WHERE dataset_id = %s",
            (req.dataset_id,),
        )
        ds_row = cur.fetchone()
        if not ds_row:
            raise HTTPException(status_code=404, detail=f"Dataset {req.dataset_id} not found")
        metadata_file = ds_row[0]
    finally:
        cur.close()
        conn.close()

    try:
        with open(metadata_file) as f:
            metadata = json.load(f)
    except FileNotFoundError:
        raise HTTPException(status_code=500, detail="Metadata file not found on disk")

    conn2 = get_backend_conn()
    cur2 = conn2.cursor()
    try:
        cur2.execute(
            "SELECT rule_description FROM rules.rules WHERE rule_id = %s",
            (req.rule_id,),
        )
        rule_row = cur2.fetchone()
        if not rule_row:
            raise HTTPException(status_code=404, detail=f"Rule {req.rule_id} not found")
        rule_description = rule_row[0]
    finally:
        cur2.close()
        conn2.close()

    try:
        sql = generate_sql(
            metadata=metadata,
            rule_description=rule_description,
            mapped_fields=req.mapped_fields,
            primary_table=req.primary_table,
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Agent error: {e}")

    return {"sql": sql}


@app.post("/save-mapping")
def save_mapping(req: SaveMappingRequest):
    """Persist (upsert) the mapping for a rule + dataset pair."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            INSERT INTO mappings.rule_mappings
                (rule_id, dataset_id, mapped_fields, primary_table, is_user_edited, generated_sql)
            VALUES (%s, %s, %s, %s, %s, %s)
            ON CONFLICT (rule_id, dataset_id) DO UPDATE SET
                mapped_fields  = EXCLUDED.mapped_fields,
                primary_table  = EXCLUDED.primary_table,
                is_user_edited = EXCLUDED.is_user_edited,
                generated_sql  = EXCLUDED.generated_sql,
                updated_at     = NOW()
            RETURNING mapping_id
            """,
            (
                req.rule_id,
                req.dataset_id,
                json.dumps(req.mapped_fields),
                req.primary_table,
                req.is_user_edited,
                req.generated_sql,
            ),
        )
        mapping_id = str(cur.fetchone()[0])
        conn.commit()
    except Exception as e:
        conn.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        cur.close()
        conn.close()

    return {"status": "saved", "mapping_id": mapping_id}


# ── Phase 3: rule execution ───────────────────────────────────

@app.post("/execute-rule")
def execute_rule(req: ExecuteRuleRequest):
    """Run the saved SQL on the target DB, store failed rows, return stats + sample."""
    conn = get_backend_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT m.generated_sql, m.primary_table,
                   d.db_host, d.db_port, d.db_name, d.db_user, d.db_password, d.schema_name
            FROM mappings.rule_mappings m
            JOIN datasets.datasets d ON d.dataset_id = m.dataset_id
            WHERE m.rule_id = %s AND m.dataset_id = %s
            ORDER BY m.updated_at DESC LIMIT 1
            """,
            (req.rule_id, req.dataset_id),
        )
        row = cur.fetchone()
    finally:
        cur.close()
        conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="No saved mapping found for this rule/dataset")

    generated_sql, primary_table, db_host, db_port, db_name, db_user, db_password, schema_name = row
    generated_sql = generated_sql.rstrip(";").strip() if generated_sql else generated_sql

    if not generated_sql:
        raise HTTPException(status_code=400, detail="No SQL generated for this mapping. Generate SQL first.")
    if not db_user or not db_password:
        raise HTTPException(
            status_code=400,
            detail="Dataset credentials not stored. Please re-ingest this dataset to save connection credentials.",
        )

    # Connect to the target (customer) database
    try:
        target_conn = psycopg2.connect(
            host=db_host,
            port=db_port,
            dbname=db_name,
            user=db_user,
            password=db_password,
            options=f"-c search_path={schema_name},public",
            connect_timeout=15,
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not connect to target database: {e}")

    try:
        target_cur = target_conn.cursor()

        # Fetch top-10 sample and full count via subquery wrappers
        target_cur.execute(f"SELECT COUNT(*) FROM ({generated_sql}) _failed")
        failed_count = target_cur.fetchone()[0]

        target_cur.execute(f"SELECT * FROM ({generated_sql}) _failed LIMIT 10")
        col_names = [desc[0] for desc in target_cur.description]
        sample_rows = [dict(zip(col_names, r)) for r in target_cur.fetchall()]

        target_cur.execute(f"SELECT COUNT(*) FROM {primary_table}")
        total_rows = target_cur.fetchone()[0]
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"SQL execution failed: {e}")
    finally:
        target_cur.close()
        target_conn.close()

    pass_pct = round((total_rows - failed_count) / total_rows * 100, 2) if total_rows > 0 else 100.0
    execution_id = str(uuid.uuid4())

    # Sanitise rule_id to a valid Postgres identifier: CTL-001-R1 → ctl_001_r1_failures
    safe_rule = re.sub(r"[^a-z0-9]", "_", req.rule_id.lower())
    failures_table = f"{safe_rule}_failures"

    # Store results in backend DB under rule_results schema
    conn2 = get_backend_conn()
    cur2 = conn2.cursor()
    try:
        cur2.execute("CREATE SCHEMA IF NOT EXISTS rule_results")
        cur2.execute(
            """
            CREATE TABLE IF NOT EXISTS rule_results.executions (
                execution_id  UUID PRIMARY KEY,
                rule_id       TEXT NOT NULL,
                dataset_id    UUID NOT NULL,
                total_rows    BIGINT,
                failed_count  BIGINT,
                pass_pct      NUMERIC(6,2),
                executed_at   TIMESTAMPTZ DEFAULT NOW()
            )
            """
        )
        cur2.execute(
            f"""
            CREATE TABLE IF NOT EXISTS rule_results.{failures_table} (
                id            SERIAL PRIMARY KEY,
                execution_id  UUID NOT NULL,
                row_data      JSONB NOT NULL,
                stored_at     TIMESTAMPTZ DEFAULT NOW()
            )
            """
        )
        cur2.execute(
            """
            INSERT INTO rule_results.executions
                (execution_id, rule_id, dataset_id, total_rows, failed_count, pass_pct)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (execution_id, req.rule_id, req.dataset_id, total_rows, failed_count, pass_pct),
        )
        # Persist all failed rows (re-run query to fetch all, not just sample)
        target_conn2 = psycopg2.connect(
            host=db_host, port=db_port, dbname=db_name,
            user=db_user, password=db_password,
            options=f"-c search_path={schema_name},public",
            connect_timeout=15,
        )
        try:
            tc2 = target_conn2.cursor()
            tc2.execute(generated_sql)
            all_cols = [desc[0] for desc in tc2.description]
            for failed_row in tc2:
                safe_row = {
                    k: (v.isoformat() if hasattr(v, "isoformat") else (str(v) if not isinstance(v, (str, int, float, bool, type(None))) else v))
                    for k, v in zip(all_cols, failed_row)
                }
                cur2.execute(
                    f"INSERT INTO rule_results.{failures_table} (execution_id, row_data) VALUES (%s, %s)",
                    (execution_id, json.dumps(safe_row)),
                )
        finally:
            tc2.close()
            target_conn2.close()

        conn2.commit()
    except Exception as e:
        conn2.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to store results: {e}")
    finally:
        cur2.close()
        conn2.close()

    # Serialise sample rows for JSON response
    safe_sample = [
        {
            k: (v.isoformat() if hasattr(v, "isoformat") else (str(v) if not isinstance(v, (str, int, float, bool, type(None))) else v))
            for k, v in row.items()
        }
        for row in sample_rows
    ]

    return {
        "execution_id": execution_id,
        "total_rows": total_rows,
        "failed_count": failed_count,
        "pass_pct": pass_pct,
        "columns": col_names,
        "sample_rows": safe_sample,
    }

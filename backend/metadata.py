import json
from collections import defaultdict
import psycopg2


SAMPLE_VALUE_LIMIT = 5


def get_conn(creds: dict):
    return psycopg2.connect(
        host=creds["host"],
        port=creds.get("port", 5432),
        dbname=creds["dbname"],
        user=creds["user"],
        password=creds["password"],
    )


def list_schemas(creds: dict) -> list[str]:
    conn = get_conn(creds)
    cur = conn.cursor()
    cur.execute("""
        SELECT schema_name
        FROM information_schema.schemata
        WHERE schema_name NOT IN ('pg_catalog','information_schema','pg_toast')
          AND schema_name NOT LIKE 'pg_temp_%'
          AND schema_name NOT LIKE 'pg_toast_temp_%'
        ORDER BY schema_name
    """)
    schemas = [r[0] for r in cur.fetchall()]
    cur.close()
    conn.close()
    return schemas


def _get_tables(cur, schema):
    cur.execute("""
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = %s
          AND table_type IN ('BASE TABLE', 'VIEW')
        ORDER BY table_name
    """, (schema,))
    return [r[0] for r in cur.fetchall()]


def _get_primary_keys(cur, schema, table):
    cur.execute("""
        SELECT kcu.column_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON kcu.constraint_name = tc.constraint_name
         AND kcu.table_schema    = tc.table_schema
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = %s
          AND tc.table_name   = %s
        ORDER BY kcu.ordinal_position
    """, (schema, table))
    return [r[0] for r in cur.fetchall()]


def _get_foreign_keys(cur, schema, table):
    cur.execute("""
        SELECT
            kcu.column_name,
            ccu.table_schema  AS foreign_schema,
            ccu.table_name    AS foreign_table,
            ccu.column_name   AS foreign_column,
            tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON kcu.constraint_name = tc.constraint_name
         AND kcu.table_schema    = tc.table_schema
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = %s
          AND tc.table_name   = %s
    """, (schema, table))
    return {
        r[0]: {
            "constraint_name": r[4],
            "foreign_schema":  r[1],
            "foreign_table":   r[2],
            "foreign_column":  r[3],
        }
        for r in cur.fetchall()
    }


def _get_columns(cur, schema, table):
    cur.execute("""
        SELECT column_name, data_type, is_nullable
        FROM information_schema.columns
        WHERE table_schema = %s AND table_name = %s
        ORDER BY ordinal_position
    """, (schema, table))
    return cur.fetchall()


def _get_sample_values(cur, schema, table, column, limit):
    try:
        cur.execute(
            f'SELECT DISTINCT "{column}" FROM "{schema}"."{table}" '
            f'WHERE "{column}" IS NOT NULL LIMIT %s',
            (limit,)
        )
        return [str(r[0]) for r in cur.fetchall()]
    except Exception:
        return []


def _build_fk_joins(all_fks):
    joins = []
    seen = set()
    for table, fk_map in all_fks.items():
        for col, ref in fk_map.items():
            a = f"{table}.{col}"
            b = f"{ref['foreign_table']}.{ref['foreign_column']}"
            key = tuple(sorted([a, b]))
            if key not in seen:
                seen.add(key)
                joins.append({"from": a, "to": b, "join_type": "fk_enforced"})
    return joins, seen


def _infer_joins_by_column_name(tables_columns, fk_join_keys):
    col_to_tables = defaultdict(list)
    for table, cols in tables_columns.items():
        for col in cols:
            col_to_tables[col].append(table)

    joins = []
    seen = set()
    for col, tbls in col_to_tables.items():
        if len(tbls) > 1:
            for i in range(len(tbls)):
                for j in range(i + 1, len(tbls)):
                    a = f"{tbls[i]}.{col}"
                    b = f"{tbls[j]}.{col}"
                    key = tuple(sorted([a, b]))
                    if key not in fk_join_keys and key not in seen:
                        seen.add(key)
                        joins.append({"from": a, "to": b, "join_type": "inferred_by_column_name"})
    return joins


def generate_metadata(creds: dict, schema: str) -> dict:
    conn = get_conn(creds)
    cur = conn.cursor()

    tables = _get_tables(cur, schema)
    all_fks = {}
    tables_cols = {}
    output = {"schema": schema, "tables": {}, "join_map": []}

    for table in tables:
        primary_keys = _get_primary_keys(cur, schema, table)
        fk_map = _get_foreign_keys(cur, schema, table)
        columns_raw = _get_columns(cur, schema, table)

        all_fks[table] = fk_map
        tables_cols[table] = [c[0] for c in columns_raw]

        columns_out = {}
        for col_name, data_type, is_nullable in columns_raw:
            sample_values = _get_sample_values(cur, schema, table, col_name, SAMPLE_VALUE_LIMIT)
            col_entry = {"type": data_type, "nullable": is_nullable == "YES"}
            if sample_values:
                col_entry["sample_values"] = sample_values
            if col_name in fk_map:
                col_entry["foreign_key"] = fk_map[col_name]
            columns_out[col_name] = col_entry

        output["tables"][table] = {
            "primary_key": (
                primary_keys[0] if len(primary_keys) == 1
                else primary_keys if primary_keys
                else None
            ),
            "columns": columns_out,
        }

    fk_joins, fk_join_keys = _build_fk_joins(all_fks)
    inferred_joins = _infer_joins_by_column_name(tables_cols, fk_join_keys)
    output["join_map"] = fk_joins + inferred_joins

    cur.close()
    conn.close()
    return output

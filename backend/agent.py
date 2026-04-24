import json
import os
import urllib.request
import urllib.error
from dotenv import load_dotenv

load_dotenv()

_BEDROCK_API_KEY = os.getenv("BEDROCK_API_KEY")
_REGION         = os.getenv("BEDROCK_REGION")
_MODEL_ID       = os.getenv("BEDROCK_MODEL_ID")


def _call_bedrock(system: str, user_content: str, max_tokens: int = 2048) -> str:
    payload = json.dumps({
        "anthropic_version": "bedrock-2023-05-31",
        "max_tokens": max_tokens,
        "system": system,
        "messages": [{"role": "user", "content": user_content}],
    }).encode("utf-8")

    url = f"https://bedrock-runtime.{_REGION}.amazonaws.com/model/{_MODEL_ID}/invoke"
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": f"Bearer {_BEDROCK_API_KEY}",
            "Content-Type": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req) as response:
            result = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        error_body = e.read().decode("utf-8")
        raise RuntimeError(f"Bedrock HTTP {e.code}: {error_body}")

    return result["content"][0]["text"]


_MAP_SYSTEM = """\
You are a data mapping expert. Given a database schema metadata JSON and a business rule, \
identify which columns and tables in the schema are relevant to enforcing that rule.

Respond with valid JSON only — no explanation, no markdown fences — using exactly this structure:
{
  "mapped_fields": [
    {"table": "<table_name>", "column": "<column_name>", "confidence": <0.0-1.0>}
  ],
  "primary_table": "<table_name>"
}

Constraints:
- Only reference tables and columns that exist in the provided metadata.
- primary_table must be one of the tables in the metadata.
- Order mapped_fields by confidence descending.
- confidence is a float between 0.0 and 1.0.
- If no fields can be confidently mapped, return an empty mapped_fields array and your best guess for primary_table.\
"""


def map_rule(
    metadata: dict,
    rule_description: str,
    inferred_data_source: str | None = None,
    inferred_applicable_fields: list[str] | None = None,
    permitted_values: list[str] | None = None,
) -> dict:
    parts = [f"## Rule\n{rule_description}"]

    if inferred_data_source:
        parts.append(f"## Inferred Data Source\n{inferred_data_source}")
    if inferred_applicable_fields:
        parts.append("## Inferred Applicable Fields\n" + "\n".join(f"- {f}" for f in inferred_applicable_fields))
    if permitted_values:
        parts.append("## Permitted Values\n" + "\n".join(f"- {v}" for v in permitted_values))

    parts.append(f"## Schema Metadata\n{json.dumps(metadata, indent=2)}")

    text = _call_bedrock(_MAP_SYSTEM, "\n\n".join(parts), max_tokens=1024)
    return json.loads(text)


_SQL_SYSTEM = """\
You are a PostgreSQL expert. Your task is to write a single SELECT query that returns the records \
that FAIL (violate) a given data quality rule.

Rules for your response:
- Output ONLY the raw SQL — no explanation, no markdown code fences, no backticks.
- The query must SELECT all columns from the primary table (SELECT primary_table.*).
- Query FROM the primary table; JOIN other tables only when required by the rule logic.
- The WHERE clause must match rows that VIOLATE the rule (i.e. failed records).
- Do NOT add LIMIT.
- Use standard PostgreSQL syntax; qualify column names with the table name where ambiguous.\
"""


def generate_sql(
    metadata: dict,
    rule_description: str,
    mapped_fields: list[dict],
    primary_table: str,
) -> str:
    # Only pass metadata for tables actually involved — keeps prompt focused
    tables_needed = {primary_table} | {f["table"] for f in mapped_fields}
    tables_meta = {t: metadata["tables"][t] for t in tables_needed if t in metadata["tables"]}
    join_hints = [
        j for j in metadata.get("join_map", [])
        if j["from"].split(".")[0] in tables_needed or j["to"].split(".")[0] in tables_needed
    ]

    parts = [
        f"## Rule\n{rule_description}",
        f"## Primary Table\n{primary_table}",
        "## Mapped Fields\n" + json.dumps(mapped_fields, indent=2),
        "## Relevant Table Schemas\n" + json.dumps(tables_meta, indent=2),
    ]
    if join_hints:
        parts.append("## Join Hints\n" + json.dumps(join_hints, indent=2))

    sql = _call_bedrock(_SQL_SYSTEM, "\n\n".join(parts), max_tokens=2048).strip()

    # Strip accidental markdown wrapping
    if sql.startswith("```"):
        lines = sql.splitlines()
        sql = "\n".join(lines[1:]).rsplit("```", 1)[0].strip()

    return sql.rstrip(";").strip()

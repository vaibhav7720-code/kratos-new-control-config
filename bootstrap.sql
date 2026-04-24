-- ============================================================
--  bootstrap.sql
--  Run this ONCE against your backend PostgreSQL database to
--  create all schemas and tables needed by the Kratos engine.
--
--  psql -h HOST -U USER -d YOUR_BACKEND_DB -f bootstrap.sql
-- ============================================================


-- ── Schemas ──────────────────────────────────────────────────
CREATE SCHEMA IF NOT EXISTS rules;
CREATE SCHEMA IF NOT EXISTS datasets;
CREATE SCHEMA IF NOT EXISTS mappings;
CREATE SCHEMA IF NOT EXISTS rule_results;


-- ── rules.controls ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rules.controls (
    control_id          TEXT PRIMARY KEY,
    control_name        TEXT NOT NULL,
    control_description TEXT NOT NULL
);


-- ── rules.rules ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS rules.rules (
    rule_id                    TEXT PRIMARY KEY,
    control_id                 TEXT NOT NULL REFERENCES rules.controls(control_id),
    rule_description           TEXT NOT NULL,
    inferred_data_source       TEXT,
    inferred_applicable_fields TEXT[],
    permitted_values           TEXT[]
);


-- ── datasets.datasets ────────────────────────────────────────
--  Stores one row per ingested schema. Credentials are kept so
--  the engine can reconnect at execution time.
CREATE TABLE IF NOT EXISTS datasets.datasets (
    dataset_id    UUID    PRIMARY KEY,
    schema_name   TEXT    NOT NULL,
    db_host       TEXT    NOT NULL,
    db_name       TEXT    NOT NULL,
    db_port       INTEGER NOT NULL DEFAULT 5432,
    db_user       TEXT,
    db_password   TEXT,
    table_count   INTEGER NOT NULL DEFAULT 0,
    metadata_file TEXT    NOT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT NOW()
);


-- ── datasets.dataset_tables ───────────────────────────────────
CREATE TABLE IF NOT EXISTS datasets.dataset_tables (
    table_id   UUID PRIMARY KEY,
    dataset_id UUID NOT NULL REFERENCES datasets.datasets(dataset_id) ON DELETE CASCADE,
    table_name TEXT NOT NULL
);


-- ── mappings.rule_mappings ────────────────────────────────────
--  One row per rule+dataset pair. Stores the LLM-chosen (or
--  user-edited) field mapping and the generated validation SQL.
CREATE TABLE IF NOT EXISTS mappings.rule_mappings (
    mapping_id     UUID    PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_id        TEXT    NOT NULL REFERENCES rules.rules(rule_id),
    dataset_id     UUID    NOT NULL REFERENCES datasets.datasets(dataset_id),
    mapped_fields  JSONB   NOT NULL DEFAULT '[]',
    primary_table  TEXT,
    is_user_edited BOOLEAN NOT NULL DEFAULT FALSE,
    generated_sql  TEXT,
    created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (rule_id, dataset_id)
);


-- ── rule_results.executions ───────────────────────────────────
--  One row per rule execution run. Tracks pass rate over time.
CREATE TABLE IF NOT EXISTS rule_results.executions (
    execution_id  UUID          PRIMARY KEY,
    rule_id       TEXT          NOT NULL,
    dataset_id    UUID          NOT NULL,
    total_rows    BIGINT,
    failed_count  BIGINT,
    pass_pct      NUMERIC(6,2),
    executed_at   TIMESTAMPTZ   DEFAULT NOW()
);

--  NOTE: Per-rule failure tables are created automatically by the
--  backend on first execution, named rule_results.<rule_id>_failures
--  (e.g. rule_results.r001_failures). No manual DDL needed for them.


-- ── Helper: auto-update updated_at on rule_mappings ──────────
CREATE OR REPLACE FUNCTION mappings.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_rule_mappings_updated_at ON mappings.rule_mappings;
CREATE TRIGGER trg_rule_mappings_updated_at
    BEFORE UPDATE ON mappings.rule_mappings
    FOR EACH ROW EXECUTE FUNCTION mappings.set_updated_at();

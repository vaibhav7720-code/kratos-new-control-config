# Kratos — New Control Configuration and Execution

An AI-powered data quality platform. Upload your database schema, let an LLM map your compliance rules to your columns, generate runnable PostgreSQL validation queries, execute them, and see exactly which records fail — all from a browser UI.

---

## Architecture

```
frontend/        React + Vite UI (port 5173)
backend/         FastAPI Python server (port 8000)
bootstrap.sql    One-time DDL for the backend database
seed.sql         Controls and rules seed data
mock_data.sql    DDL for the mock target schema (tables only, no data)
mock-data-csvs/  CSV files to import into the mock target schema
metadata_output/ JSON schema snapshots (auto-created by backend)
```

### Two databases

| Role | What it stores |
|------|----------------|
| **Backend DB** | Rules, controls, dataset registry, field mappings, generated SQL, execution results |
| **Target DB** | Your actual business data — the database Kratos runs validation queries against |

These can be the same PostgreSQL instance in different schemas, or completely separate servers.

---

## Prerequisites

| Tool | Version |
|------|---------|
| Python | 3.11+ |
| Node.js | 18+ |
| PostgreSQL | 14+ (backend DB) |
| AWS Bedrock access | Claude model enabled (see `.env.example`) |

---

## Step 1 — Clone and enter the repo

```bash
git clone <repo-url>
cd Rule-execution
```

---

## Step 2 — Database setup

A complete database dump is included in the repo. This is the fastest way to get everything running — it restores the backend schemas, all seed data (controls + rules), and the mock target data in one command.

### Option A — Restore from dump (recommended)

The file `dump-kratos_db-202604250113.sql` is a `pg_dump` custom-format backup of the complete `kratos_db` database.

**Via terminal (`pg_restore`)**

```bash
# 1. Create an empty database to restore into
createdb -h HOST -U USER kratos_db

# 2. Restore the dump
pg_restore -h HOST -U USER -d kratos_db --no-owner --no-acl dump-kratos_db-202604250113.sql
```

**Via DBeaver**
1. Right-click your server in DBeaver → **Create New Database** → name it `kratos_db`.
2. Right-click the new database → **Tools → Restore Backup**.
3. Set **Format** to `Custom`, browse to `dump-kratos_db-202604250113.sql`, and click **Start**.

After the restore you will have all schemas (`rules`, `datasets`, `mappings`, `rule_results`, `mock_data`) fully populated. Skip ahead to **Step 3 — Backend Python server**.

---

### Option B — Manual setup (if you can't use the dump)

Run the following files in order against your backend PostgreSQL database.

#### 2a. Create all schemas and tables

**psql**
```bash
psql -h HOST -U USER -d YOUR_BACKEND_DB -f bootstrap.sql
```

**DBeaver alternative**
1. Connect to your backend database in DBeaver.
2. Open `bootstrap.sql` via **File → Open File**.
3. Select all (`Ctrl+A`) and click **Execute Script** (or `Alt+X`).

#### 2b. Seed controls and rules

**psql**
```bash
psql -h HOST -U USER -d YOUR_BACKEND_DB -f seed.sql
```

**DBeaver alternative**
1. Open `seed.sql` in DBeaver on the same connection.
2. Select all and click **Execute Script**.

This inserts 3 controls (C001–C003) and 9 rules (R001–R009).

#### 2c. Set up mock target data

If you don't have a real target database, load the mock schema. This is two sub-steps: create the tables, then import the CSV data.

**Create tables — psql**
```bash
psql -h HOST -U USER -d YOUR_TARGET_DB -f mock_data.sql
```

**Create tables — DBeaver alternative**
1. Connect to your target database in DBeaver.
2. Open `mock_data.sql` via **File → Open File**.
3. Select all and click **Execute Script**.

**Import CSV data — DBeaver (easiest)**

The `mock-data-csvs/` folder has four files:

| CSV file | Target table |
|----------|-------------|
| `Customer.csv` | `mock_data.Customer` |
| `Account.csv` | `mock_data.Account` |
| `Account-participant.csv` | `mock_data.Account_Participant` |
| `Pending.csv` | `mock_data.Pending` |

For each table: expand your database → `mock_data` schema → `Tables` → right-click the table → **Import Data** → choose CSV → select the file → follow the wizard.

**Import CSV data — psql `\copy`**
```bash
psql -h HOST -U USER -d YOUR_TARGET_DB -c "\copy mock_data.Customer FROM 'mock-data-csvs/Customer.csv' CSV HEADER"
psql -h HOST -U USER -d YOUR_TARGET_DB -c "\copy mock_data.Account FROM 'mock-data-csvs/Account.csv' CSV HEADER"
psql -h HOST -U USER -d YOUR_TARGET_DB -c "\copy mock_data.Account_Participant FROM 'mock-data-csvs/Account-participant.csv' CSV HEADER"
psql -h HOST -U USER -d YOUR_TARGET_DB -c "\copy mock_data.Pending FROM 'mock-data-csvs/Pending.csv' CSV HEADER"
```

> Run from the repo root so relative paths resolve correctly.

---

## Step 3 — Backend Python server

### 4a. Create and activate a virtual environment

```bash
cd backend
python -m venv .venv

# macOS / Linux
source .venv/bin/activate

# Windows
.venv\Scripts\activate
```

### 4b. Install dependencies

```bash
pip install -r requirements.txt
```

### 4c. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.example .env
```

Edit `backend/.env`:

```env
# Backend database — where bootstrap.sql was run
BACKEND_DB_HOST=localhost
BACKEND_DB_PORT=5432
BACKEND_DB_NAME=your_backend_db
BACKEND_DB_USER=postgres
BACKEND_DB_PASSWORD=yourpassword

# AWS Bedrock — LLM used for field mapping and SQL generation
BEDROCK_API_KEY=your_bedrock_api_key
BEDROCK_REGION=us-east-1
BEDROCK_MODEL_ID=us.anthropic.claude-sonnet-4-5
```

> The `BEDROCK_API_KEY` is the Bearer token for the Bedrock Runtime API.  
> Ensure the model ID is enabled in your AWS account for the chosen region.

### 4d. Start the backend

```bash
uvicorn main:app --reload --port 8000
```

The API is now running at `http://localhost:8000`. You can explore it at `http://localhost:8000/docs`.

---

## Step 4 — Frontend

Open a new terminal tab from the repo root:

```bash
cd frontend
npm install
npm run dev
```

The UI is now running at `http://localhost:5173`.

---

## Step 5 — Full pipeline walkthrough

### 1. Connect a target schema

1. Open `http://localhost:5173` and go to **Datasets** in the left sidebar.
2. Enter the host, port, database name, user, and password of your **target database** (the one with your business data, or the one where you loaded the mock data).
3. Click **Connect** — available schemas are listed.
4. Click a schema name (e.g. `mock_data`) to ingest it. Kratos reads every table's columns, types, sample values, and foreign keys, then saves a metadata JSON snapshot locally.

### 2. Map rules to fields

1. Go to **Rules** in the sidebar.
2. Click any control header to expand it and see its rules.
3. Expand a rule card, select the ingested dataset from the dropdown, and click **Bind Data**.
4. The LLM inspects the metadata and returns the most relevant columns. Review the mapped fields, adjust the primary table if needed, and add or remove fields manually.

### 3. Generate SQL

1. Once fields are bound, click **Generate SQL**.
2. The LLM writes a `SELECT` query that returns rows which **violate** the rule.
3. Review or edit the SQL directly in the text area.
4. Click **Confirm & Save** to persist the mapping and SQL.

### 4. Execute the rule

1. After confirming, an **Apply Rule** button appears below the SQL.
2. Click it — Kratos connects to your target database, runs the validation query, and:
   - Shows a **pass rate badge** (green ≥ 95%, yellow ≥ 80%, red below 80%).
   - Shows the **top 10 failed rows** in a scrollable table.
   - Saves **all** failed rows to `rule_results.<rule_id>_failures` in the backend database for audit purposes.
   - Records the run in `rule_results.executions` with total rows, failed count, and pass percentage.

---

## Database schemas reference

### Backend DB (after bootstrap + seed)

```
rules.controls                   control groups
rules.rules                      individual data quality rules

datasets.datasets                one row per ingested target schema
datasets.dataset_tables          one row per table within a dataset

mappings.rule_mappings           field mappings + generated SQL per rule/dataset pair

rule_results.executions          one row per execution run (pass rate, counts)
rule_results.<rule_id>_failures  per-rule table of failed records (auto-created on first run)
```

### Target DB (mock_data schema)

```
mock_data.Customer               customer identity records
mock_data.Account                deposit accounts
mock_data.Account_Participant    account participant relationships
mock_data.Pending                pending account records
```

---

## Project file structure

```
Rule-execution/
├── backend/
│   ├── main.py             # FastAPI routes
│   ├── agent.py            # Bedrock LLM calls (mapping + SQL generation)
│   ├── db.py               # Backend DB connection helper
│   ├── metadata.py         # Target DB schema introspection
│   ├── requirements.txt
│   ├── .env.example
│   └── .env                # (git-ignored — never commit this)
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Shell + sidebar navigation
│   │   ├── App.css         # All styles
│   │   ├── views/
│   │   │   ├── DatasetsView.jsx
│   │   │   └── RulesView.jsx
│   │   └── components/
│   │       ├── RuleCard.jsx
│   │       └── ErrorBoundary.jsx
│   ├── package.json
│   └── index.html
├── mock-data-csvs/         # CSV files for importing into the mock schema
│   ├── Customer.csv
│   ├── Account.csv
│   ├── Account-participant.csv
│   └── Pending.csv
├── metadata_output/        # Auto-created; stores per-dataset JSON snapshots (git-ignored)
├── dump-kratos_db-202604250113.sql  # Complete pg_dump — restores everything in one step
├── bootstrap.sql           # Manual alternative: backend DB DDL
├── seed.sql                # Manual alternative: controls and rules seed data
└── mock_data.sql           # Manual alternative: mock target schema DDL (tables only)
```

---

## Common errors

| Error | Cause | Fix |
|-------|-------|-----|
| `column "generated_sql" does not exist` | Old bootstrap without Phase 3 changes | Re-run the updated `bootstrap.sql` |
| `column "db_user" does not exist` | Old bootstrap without credential columns | Re-run the updated `bootstrap.sql` |
| `Dataset credentials not stored` | Dataset was ingested before credential storage was added | Re-ingest the dataset from the Datasets tab |
| `SQL execution failed: syntax error at or near ";"` | Stale SQL in DB with trailing semicolon | Re-generate SQL for the rule and confirm again |
| `Could not connect to target database` | Wrong credentials or unreachable host | Re-ingest the dataset with correct credentials |
| `Metadata file not found on disk` | `metadata_output/` was deleted | Re-ingest the dataset |

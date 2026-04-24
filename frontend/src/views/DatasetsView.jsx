import { useState } from "react";

const API = "http://localhost:8000";
const STEPS = { CREDENTIALS: "credentials", SCHEMA_SELECT: "schema_select", INGESTING: "ingesting", DONE: "done" };
const DEFAULT_CREDS = { host: "", port: "5432", dbname: "", user: "", password: "" };

export default function DatasetsView({ onDatasetAdded }) {
  const [step, setStep] = useState(STEPS.CREDENTIALS);
  const [creds, setCreds] = useState(DEFAULT_CREDS);
  const [schemas, setSchemas] = useState([]);
  const [selectedSchema, setSelectedSchema] = useState("");
  const [ingestedSchema, setIngestedSchema] = useState("");
  const [tableCount, setTableCount] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleConnect(e) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API}/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...creds, port: Number(creds.port) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Connection failed");
      setSchemas(data.schemas);
      setStep(STEPS.SCHEMA_SELECT);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSchemaSelect(schema) {
    setSelectedSchema(schema);
    setError("");
    setStep(STEPS.INGESTING);
    try {
      const res = await fetch(`${API}/metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          credentials: { ...creds, port: Number(creds.port) },
          schema_name: schema,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Metadata generation failed");
      setIngestedSchema(schema);
      setTableCount(data.table_count);
      setStep(STEPS.DONE);
      onDatasetAdded?.();
    } catch (err) {
      setError(err.message);
      setStep(STEPS.SCHEMA_SELECT);
    }
  }

  function handleReset() {
    setStep(STEPS.CREDENTIALS);
    setCreds(DEFAULT_CREDS);
    setSchemas([]);
    setSelectedSchema("");
    setIngestedSchema("");
    setTableCount(0);
    setError("");
  }

  return (
    <div className="view-card">
      <h2 className="view-title">Connect a Data Source</h2>
      <p className="view-sub">Enter your PostgreSQL credentials, pick a schema, and we'll extract and save its metadata.</p>

      {error && <div className="error-banner">{error}</div>}

      {step === STEPS.CREDENTIALS && (
        <form onSubmit={handleConnect} className="form">
          <div className="field-row">
            <div className="field" style={{ flex: 2 }}>
              <label>Host</label>
              <input required placeholder="localhost" value={creds.host}
                onChange={(e) => setCreds({ ...creds, host: e.target.value })} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>Port</label>
              <input required placeholder="5432" value={creds.port}
                onChange={(e) => setCreds({ ...creds, port: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>Database Name</label>
            <input required placeholder="my_database" value={creds.dbname}
              onChange={(e) => setCreds({ ...creds, dbname: e.target.value })} />
          </div>
          <div className="field-row">
            <div className="field" style={{ flex: 1 }}>
              <label>User</label>
              <input required placeholder="postgres" value={creds.user}
                onChange={(e) => setCreds({ ...creds, user: e.target.value })} />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label>Password</label>
              <input type="password" required placeholder="••••••••" value={creds.password}
                onChange={(e) => setCreds({ ...creds, password: e.target.value })} />
            </div>
          </div>
          <button type="submit" className="btn-primary" disabled={loading}>
            {loading && <span className="spinner" />}
            {loading ? "Connecting…" : "Connect"}
          </button>
        </form>
      )}

      {step === STEPS.SCHEMA_SELECT && (
        <div className="schema-section">
          <div className="connected-badge">
            <span className="dot-green" />
            Connected to <strong>{creds.dbname}</strong>
          </div>
          <p className="pick-label">Select a schema to ingest</p>
          <div className="schema-list">
            {schemas.map((s) => (
              <button key={s} className="schema-item" onClick={() => handleSchemaSelect(s)}>
                <span className="schema-icon">⬡</span>
                {s}
                <span className="schema-arrow">→</span>
              </button>
            ))}
          </div>
          <button className="btn-ghost" onClick={handleReset}>← Change credentials</button>
        </div>
      )}

      {step === STEPS.INGESTING && (
        <div className="status-section">
          <div className="pulse-wrap">
            <div className="pulse-ring" />
            <div className="pulse-core" />
          </div>
          <p className="status-label">Connecting dataset</p>
          <p className="status-sub">Ingesting schema <strong>{selectedSchema}</strong>…</p>
          <div className="progress-bar"><div className="progress-fill" /></div>
        </div>
      )}

      {step === STEPS.DONE && (
        <div className="status-section">
          <div className="check-circle">✓</div>
          <p className="status-label success">Dataset connected</p>
          <p className="status-sub">
            Schema <strong>{ingestedSchema}</strong> ingested — {tableCount} table{tableCount !== 1 ? "s" : ""} mapped
          </p>
          <button className="btn-ghost" onClick={handleReset}>← Connect another schema</button>
        </div>
      )}
    </div>
  );
}

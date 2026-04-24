import { useState, useRef, useEffect } from "react";

const API = "http://localhost:8000";

// Guard against psycopg2 returning TEXT[] as a raw string on some driver versions
function toArr(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  return [];
}

function DatasetDropdown({ datasets, value, onChange, disabled }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selected = (datasets || []).find((d) => d.dataset_id === value);

  useEffect(() => {
    function onClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  return (
    <div className="custom-select" ref={ref}>
      <button
        type="button"
        className={`custom-select-trigger ${open ? "custom-select-trigger--open" : ""}`}
        onClick={(e) => { e.stopPropagation(); if (!disabled) setOpen((v) => !v); }}
        disabled={disabled}
      >
        <span className={selected ? "select-value" : "select-placeholder"}>
          {selected ? `${selected.schema_name} · ${selected.db_name}` : "— select ingested schema —"}
        </span>
        <span className="select-caret">{open ? "▲" : "▼"}</span>
      </button>

      {open && (
        <div className="custom-select-menu" onClick={(e) => e.stopPropagation()}>
          {(datasets || []).length === 0 && (
            <div className="select-empty">No datasets ingested yet</div>
          )}
          {(datasets || []).map((ds) => (
            <button
              key={ds.dataset_id}
              type="button"
              className={`select-option ${ds.dataset_id === value ? "select-option--active" : ""}`}
              onClick={(e) => { e.stopPropagation(); onChange(ds.dataset_id); setOpen(false); }}
            >
              <span className="option-schema">{ds.schema_name}</span>
              <span className="option-meta">{ds.db_name} · {ds.table_count} tables</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function RuleCard({ rule, datasets }) {
  const existing = rule.mapping;

  const [selectedDataset, setSelectedDataset] = useState(existing?.dataset_id ?? "");
  const [mappedFields, setMappedFields]       = useState(Array.isArray(existing?.mapped_fields) ? existing.mapped_fields : []);
  const [primaryTable, setPrimaryTable]       = useState(existing?.primary_table ?? "");
  const [isEdited, setIsEdited]               = useState(false);
  const [status, setStatus]                   = useState(existing ? "saved" : "idle");
  const [errorMsg, setErrorMsg]               = useState("");
  const [expanded, setExpanded]               = useState(false);

  // Manual field addition
  const [schemaMap, setSchemaMap]     = useState(null);
  const [addingField, setAddingField] = useState(false);
  const [pickTable, setPickTable]     = useState("");
  const [pickColumn, setPickColumn]   = useState("");

  // SQL generation
  const [generatedSql, setGeneratedSql]   = useState(existing?.generated_sql ?? "");
  const [sqlStatus, setSqlStatus]         = useState(existing?.generated_sql ? "ready" : "idle");

  // Execution
  const [execStatus, setExecStatus]   = useState("idle"); // idle | running | done | error
  const [execResult, setExecResult]   = useState(null);

  const isBusy    = status === "mapping" || status === "saving";
  const hasResults = status === "mapped" || status === "saving" || status === "saved";
  const isSqlBusy = sqlStatus === "generating";
  const hasSql    = sqlStatus === "ready" || sqlStatus === "saving";

  // Pre-fetch schema when expanding a card that already has results
  useEffect(() => {
    if (expanded && hasResults && selectedDataset && !schemaMap) {
      fetchSchemaMap(selectedDataset);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  async function fetchSchemaMap(datasetId) {
    if (schemaMap) return schemaMap;
    try {
      const res = await fetch(`${API}/dataset-schema/${datasetId}`);
      const data = await res.json();
      setSchemaMap(data);
      return data;
    } catch {
      setSchemaMap({});
      return {};
    }
  }

  async function openAddField(e) {
    e.stopPropagation();
    if (!schemaMap && selectedDataset) await fetchSchemaMap(selectedDataset);
    setPickTable("");
    setPickColumn("");
    setAddingField(true);
  }

  function commitAddField(e) {
    e.stopPropagation();
    if (!pickTable || !pickColumn) return;
    setMappedFields((prev) => [...prev, { table: pickTable, column: pickColumn, confidence: 1.0 }]);
    setIsEdited(true);
    if (status === "saved") setStatus("mapped");
    // Invalidate SQL when fields change
    setSqlStatus("idle");
    setGeneratedSql("");
    setAddingField(false);
    setPickTable("");
    setPickColumn("");
  }

  async function handleMap(e) {
    e.stopPropagation();
    if (!selectedDataset) return;
    setStatus("mapping");
    setErrorMsg("");
    setSqlStatus("idle");
    setGeneratedSql("");
    try {
      const res = await fetch(`${API}/map-rule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule_id: rule.rule_id, dataset_id: selectedDataset }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Mapping failed");
      setMappedFields(Array.isArray(data.mapped_fields) ? data.mapped_fields : []);
      setPrimaryTable(typeof data.primary_table === "string" ? data.primary_table : "");
      setIsEdited(false);
      setStatus("mapped");
      fetchSchemaMap(selectedDataset);
    } catch (err) {
      setErrorMsg(err.message);
      setStatus("error");
    }
  }

  async function handleGenerateSql(e) {
    e.stopPropagation();
    setSqlStatus("generating");
    setErrorMsg("");
    try {
      const res = await fetch(`${API}/generate-sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_id: rule.rule_id,
          dataset_id: selectedDataset,
          mapped_fields: mappedFields,
          primary_table: primaryTable,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "SQL generation failed");
      setGeneratedSql(data.sql);
      setSqlStatus("ready");
    } catch (err) {
      setErrorMsg(err.message);
      setSqlStatus("error");
    }
  }

  async function handleConfirm(e) {
    e.stopPropagation();
    setStatus("saving");
    try {
      const res = await fetch(`${API}/save-mapping`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_id: rule.rule_id,
          dataset_id: selectedDataset,
          mapped_fields: mappedFields,
          primary_table: primaryTable,
          is_user_edited: isEdited,
          generated_sql: generatedSql || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Save failed");
      setStatus("saved");
      setIsEdited(false);
    } catch (err) {
      setErrorMsg(err.message);
      setStatus("error");
    }
  }

  async function handleExecute(e) {
    e.stopPropagation();
    setExecStatus("running");
    setExecResult(null);
    try {
      const res = await fetch(`${API}/execute-rule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rule_id: rule.rule_id, dataset_id: selectedDataset }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Execution failed");
      setExecResult(data);
      setExecStatus("done");
    } catch (err) {
      setExecResult({ error: err.message });
      setExecStatus("error");
    }
  }

  function removeField(idx, e) {
    e.stopPropagation();
    setMappedFields((prev) => prev.filter((_, i) => i !== idx));
    setIsEdited(true);
    if (status === "saved") setStatus("mapped");
    // Invalidate SQL when fields change
    setSqlStatus("idle");
    setGeneratedSql("");
  }

  const statusBadge = {
    idle:    null,
    mapping: <span className="badge badge-blue">Mapping…</span>,
    mapped:  <span className="badge badge-yellow">{isEdited ? "Edited" : "Mapped"}</span>,
    saving:  <span className="badge badge-blue">Saving…</span>,
    saved:   <span className="badge badge-green">Confirmed</span>,
    error:   <span className="badge badge-red">Error</span>,
  }[status] ?? null;

  const canEdit = status !== "saved";

  return (
    <div className={`rule-card ${status === "saved" ? "rule-card--confirmed" : ""}`}>
      <div className="rule-card-header" onClick={() => setExpanded((v) => !v)}>
        <div className="rule-card-left">
          <span className="rule-id">{rule.rule_id}</span>
          <p className="rule-desc">{rule.rule_description}</p>
        </div>
        <div className="rule-card-right">
          {statusBadge}
          <span className="rule-chevron">{expanded ? "▲" : "▼"}</span>
        </div>
      </div>

      {expanded && (
        <div className="rule-card-body" onClick={(e) => e.stopPropagation()}>

          {errorMsg && (
            <div className="error-banner small-error">{errorMsg}</div>
          )}

          {/* Hint tags */}
          {(rule.inferred_data_source || toArr(rule.inferred_applicable_fields).length || toArr(rule.permitted_values).length) && (
            <div className="rule-tags">
              {rule.inferred_data_source && (
                <span className="tag tag-blue">source: {rule.inferred_data_source}</span>
              )}
              {toArr(rule.inferred_applicable_fields).map((f) => (
                <span key={f} className="tag tag-purple">{f}</span>
              ))}
              {toArr(rule.permitted_values).map((v) => (
                <span key={v} className="tag tag-orange">{v}</span>
              ))}
            </div>
          )}

          {/* Dataset selector + map button */}
          <div className="rule-dataset-row">
            <div style={{ flex: 1 }}>
              <div className="field-label">Dataset</div>
              <DatasetDropdown
                datasets={datasets || []}
                value={selectedDataset}
                onChange={setSelectedDataset}
                disabled={isBusy}
              />
            </div>
            <button
              className="btn-primary btn-map"
              onClick={handleMap}
              disabled={!selectedDataset || isBusy}
            >
              {status === "mapping"
                ? <><span className="spinner" /> Mapping…</>
                : "Bind Data"}
            </button>
          </div>

          {/* Mapped results */}
          {hasResults && (
            <div className="mapped-section">
              <div className="mapped-header">
                <span className="mapped-label">Binded Fields</span>
                <span className="primary-table-row">
                  Primary table:&nbsp;
                  <select
                    className="primary-table-select"
                    value={primaryTable}
                    disabled={!canEdit}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      setPrimaryTable(e.target.value);
                      setIsEdited(true);
                      if (status === "saved") setStatus("mapped");
                      setSqlStatus("idle");
                      setGeneratedSql("");
                    }}
                  >
                    {primaryTable && !Object.keys(schemaMap || {}).includes(primaryTable) && (
                      <option value={primaryTable}>{primaryTable}</option>
                    )}
                    {Object.keys(schemaMap || {}).length === 0 && !primaryTable && (
                      <option value="">— loading tables —</option>
                    )}
                    {Object.keys(schemaMap || {}).map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </span>
              </div>

              <div className="field-chips">
                {mappedFields.length === 0 && (
                  <p className="no-fields">No fields mapped — agent found no matches.</p>
                )}
                {mappedFields.map((f, i) => (
                  <div key={i} className="field-chip">
                    <span className="chip-table">{f.table}</span>
                    <span className="chip-dot">.</span>
                    <span className="chip-col">{f.column}</span>
                    <span className="chip-conf">{Math.round((f.confidence ?? 0) * 100)}%</span>
                    {canEdit && (
                      <button className="chip-remove" onClick={(e) => removeField(i, e)}>✕</button>
                    )}
                  </div>
                ))}
              </div>

              {canEdit && (
                addingField ? (
                  <div className="add-field-row" onClick={(e) => e.stopPropagation()}>
                    <select
                      className="add-field-select"
                      value={pickTable}
                      onChange={(e) => { setPickTable(e.target.value); setPickColumn(""); }}
                    >
                      <option value="">— table —</option>
                      {Object.keys(schemaMap || {}).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                    <select
                      className="add-field-select"
                      value={pickColumn}
                      onChange={(e) => setPickColumn(e.target.value)}
                      disabled={!pickTable}
                    >
                      <option value="">— column —</option>
                      {(schemaMap?.[pickTable] || []).map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <button
                      className="btn-primary btn-add-field-confirm"
                      onClick={commitAddField}
                      disabled={!pickTable || !pickColumn}
                    >
                      Add
                    </button>
                    <button
                      className="btn-ghost"
                      onClick={(e) => { e.stopPropagation(); setAddingField(false); }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button className="btn-ghost btn-add-field" onClick={openAddField}>
                    + Add field
                  </button>
                )
              )}

              {/* SQL section */}
              <div className="sql-section">
                <div className="sql-section-header">
                  <span className="mapped-label">Generated SQL</span>
                  {canEdit && (
                    <button
                      className="btn-primary btn-gen-sql"
                      onClick={handleGenerateSql}
                      disabled={isSqlBusy || !primaryTable || isBusy}
                    >
                      {isSqlBusy
                        ? <><span className="spinner" /> Generating…</>
                        : hasSql ? "Regenerate SQL" : "Generate SQL"}
                    </button>
                  )}
                </div>

                {hasSql && (
                  <textarea
                    className="sql-textarea"
                    value={generatedSql}
                    readOnly={!canEdit}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setGeneratedSql(e.target.value)}
                    spellCheck={false}
                  />
                )}

                {!hasSql && !isSqlBusy && canEdit && (
                  <p className="sql-hint">
                    Review mapped fields and primary table, then generate the SQL query that returns failing records.
                  </p>
                )}

                {status === "saved" && !hasSql && (
                  <p className="sql-hint">No SQL generated for this mapping.</p>
                )}
              </div>

              {/* Action buttons */}
              {status === "saved" ? (
                <button
                  className="btn-ghost btn-reopen"
                  onClick={(e) => { e.stopPropagation(); setStatus("mapped"); }}
                >
                  Edit mapping
                </button>
              ) : (
                <button
                  className="btn-primary btn-confirm"
                  onClick={handleConfirm}
                  disabled={isBusy || isSqlBusy}
                >
                  {status === "saving"
                    ? <><span className="spinner" /> Saving…</>
                    : "Confirm & Save"}
                </button>
              )}

              {/* Execution section — only visible when saved + SQL exists */}
              {status === "saved" && generatedSql && (
                <div className="exec-section">
                  <div className="exec-section-header">
                    <span className="mapped-label">Rule Execution</span>
                    <button
                      className="btn-apply"
                      onClick={handleExecute}
                      disabled={execStatus === "running"}
                    >
                      {execStatus === "running"
                        ? <><span className="spinner" /> Running…</>
                        : execStatus === "done" ? "Re-run Rule" : "Apply Rule"}
                    </button>
                  </div>

                  {execStatus === "error" && (
                    <div className="error-banner small-error">{execResult?.error}</div>
                  )}

                  {execStatus === "done" && execResult && (
                    <div className="exec-result">
                      <div className="exec-stats">
                        <div className={`pass-rate-badge ${execResult.pass_pct >= 95 ? "pass-rate-badge--good" : execResult.pass_pct >= 80 ? "pass-rate-badge--warn" : "pass-rate-badge--bad"}`}>
                          {execResult.pass_pct}% pass rate
                        </div>
                        <span className="exec-counts">
                          {execResult.failed_count.toLocaleString()} failed
                          &nbsp;/&nbsp;
                          {execResult.total_rows.toLocaleString()} total rows
                        </span>
                      </div>

                      {execResult.sample_rows.length > 0 ? (
                        <div className="failed-rows-wrap">
                          <p className="failed-rows-label">Top {execResult.sample_rows.length} failed rows</p>
                          <div className="failed-rows-scroll">
                            <table className="failed-rows-table">
                              <thead>
                                <tr>
                                  {execResult.columns.map((c) => (
                                    <th key={c}>{c}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {execResult.sample_rows.map((row, i) => (
                                  <tr key={i}>
                                    {execResult.columns.map((c) => (
                                      <td key={c}>{row[c] === null || row[c] === undefined ? <span className="null-cell">NULL</span> : String(row[c])}</td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ) : (
                        <p className="exec-no-failures">No failing records found — all rows pass this rule.</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        </div>
      )}
    </div>
  );
}

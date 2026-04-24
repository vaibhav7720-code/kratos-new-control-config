import { useEffect, useState } from "react";
import RuleCard from "../components/RuleCard";
import ErrorBoundary from "../components/ErrorBoundary";

const API = "http://localhost:8000";

export default function RulesView({ datasetsVersion }) {
  const [controls, setControls]       = useState([]);
  const [datasets, setDatasets]       = useState([]);
  const [openControls, setOpenControls] = useState(new Set());
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState("");

  useEffect(() => {
    Promise.all([
      fetch(`${API}/controls`).then((r) => r.json()),
      fetch(`${API}/datasets`).then((r) => r.json()),
    ])
      .then(([c, d]) => {
        setControls(c);
        setDatasets(d);
        if (c.length > 0) setOpenControls(new Set([c[0].control_id]));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [datasetsVersion]);

  function toggleControl(id) {
    setOpenControls((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (loading) {
    return (
      <div className="view-card center-content">
        <div className="pulse-wrap"><div className="pulse-ring" /><div className="pulse-core" /></div>
        <p className="status-sub">Loading controls and rules…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="view-card">
        <div className="error-banner">{error}</div>
      </div>
    );
  }

  const totalRules     = controls.reduce((s, c) => s + c.rules.length, 0);
  const confirmedRules = controls.reduce((s, c) => s + c.rules.filter((r) => r.mapping).length, 0);

  return (
    <div className="rules-page">

      {/* Page header */}
      <div className="rules-page-header">
        <div>
          <h1 className="rules-page-title">Rules</h1>
          <p className="rules-page-sub">Map each rule to a dataset and generate the validation SQL.</p>
        </div>
        <div className="rules-overall-badge">
          {confirmedRules} / {totalRules} confirmed
        </div>
      </div>

      {datasets.length === 0 && (
        <div className="info-banner">
          No datasets ingested yet. Go to <strong>Datasets</strong> and connect a schema first.
        </div>
      )}

      {/* Coverage gap section */}
      <div className="coverage-gap-section">
        <span className="coverage-gap-title">Gaps — not yet built</span>
      </div>

      {/* Controls accordion */}
      <div className="controls-accordion">
        {controls.map((ctrl) => {
          const isOpen      = openControls.has(ctrl.control_id);
          const confirmed   = ctrl.rules.filter((r) => r.mapping).length;
          const total       = ctrl.rules.length;
          const allDone     = confirmed === total && total > 0;

          return (
            <div key={ctrl.control_id} className={`ctrl-block ${allDone ? "ctrl-block--done" : ""}`}>
              <button
                className="ctrl-header"
                onClick={() => toggleControl(ctrl.control_id)}
              >
                <div className="ctrl-id-badge">{ctrl.control_id}</div>
                <div className="ctrl-header-center">
                  <span className="ctrl-name">{ctrl.control_name}</span>
                  {ctrl.control_description && (
                    <span className="ctrl-desc-inline">{ctrl.control_description}</span>
                  )}
                </div>
                <div className="ctrl-header-right">
                  <span className={`ctrl-pill ${allDone ? "ctrl-pill--done" : ""}`}>
                    {confirmed}/{total}
                  </span>
                  <span className="ctrl-chevron">{isOpen ? "▲" : "▼"}</span>
                </div>
              </button>

              {isOpen && (
                <div className="ctrl-body">
                  <div className="rules-list">
                    {ctrl.rules.map((rule) => (
                      <ErrorBoundary key={rule.rule_id}>
                        <RuleCard rule={rule} datasets={datasets} />
                      </ErrorBoundary>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
}

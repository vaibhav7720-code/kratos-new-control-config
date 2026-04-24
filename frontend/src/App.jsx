import { useState } from "react";
import DatasetsView from "./views/DatasetsView";
import RulesView from "./views/RulesView";
import "./App.css";

const NAV = [
  { id: "datasets", label: "Datasets",    icon: "⬡" },
  { id: "rules",    label: "Rules",        icon: "⚡" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("datasets");
  const [datasetsVersion, setDatasetsVersion] = useState(0);

  return (
    <div className="app">
      <aside className="app-sidebar">
        <div className="sidebar-logo">
          <div className="logo-dot" />
          <span className="logo-text">Kratos</span>
        </div>
        <nav className="sidebar-nav">
          {NAV.map((n) => (
            <button
              key={n.id}
              className={`sidebar-item ${activeTab === n.id ? "sidebar-item--active" : ""}`}
              onClick={() => setActiveTab(n.id)}
            >
              <span className="sidebar-icon">{n.icon}</span>
              {n.label}
            </button>
          ))}
        </nav>
      </aside>

      <main className="app-main">
        {activeTab === "datasets" && (
          <DatasetsView onDatasetAdded={() => setDatasetsVersion((v) => v + 1)} />
        )}
        {activeTab === "rules" && (
          <RulesView datasetsVersion={datasetsVersion} />
        )}
      </main>
    </div>
  );
}

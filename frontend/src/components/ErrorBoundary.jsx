import { Component } from "react";

export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(e) {
    return { error: e };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          background: "#2d1b1b", border: "1px solid #7f1d1d",
          borderRadius: 12, color: "#fca5a5",
          fontFamily: "monospace", margin: 24, padding: 24,
        }}>
          <strong style={{ fontSize: 14 }}>Render error — copy this and share it:</strong>
          <pre style={{ marginTop: 12, fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
            {this.state.error.message}{"\n\n"}{this.state.error.stack}
          </pre>
          <button
            onClick={() => this.setState({ error: null })}
            style={{
              marginTop: 16, background: "#7f1d1d", border: "none",
              borderRadius: 6, color: "#fca5a5", cursor: "pointer",
              fontSize: 13, padding: "8px 14px",
            }}
          >
            Dismiss
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

import { Component, type ErrorInfo, type ReactNode } from "react";

interface State { error: Error | null }

/** Tanpa ini, error saat render membuat seluruh layar putih tanpa petunjuk (terutama di APK, yang tidak punya console). */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error): State { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" style={{ padding: 24, fontFamily: "system-ui, sans-serif", color: "inherit" }}>
        <h1 style={{ fontSize: 20 }}>FamFin gagal ditampilkan</h1>
        <p>Data kamu tidak dihapus. Coba muat ulang; kalau tetap begini, kirim pesan di bawah ke pengembang.</p>
        <pre style={{ whiteSpace: "pre-wrap", background: "rgba(127,127,127,.18)", padding: 12, borderRadius: 8, fontSize: 12 }}>{error.message}</pre>
        <button type="button" onClick={() => location.reload()} style={{ padding: "10px 16px" }}>Muat ulang</button>
      </div>
    );
  }
}

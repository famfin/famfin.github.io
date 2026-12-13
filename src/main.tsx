import React from "react";
import ReactDOM from "react-dom/client";
// Font di-bundle lokal (tanpa Google Fonts) supaya jalan offline dan tidak menghubungi server pihak ketiga.
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-800.css";
import App from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { isNativeAndroid } from "./nativeBridge";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>
);

// Service worker hanya didaftarkan di build produksi (di dev tidak aktif).
// Di APK aset sudah ada di dalam aplikasi: service worker hanya berisiko menyajikan versi lama setelah APK diperbarui,
// jadi di sana tidak didaftarkan dan sisa SW/cache dari versi sebelumnya dibersihkan.
if (isNativeAndroid()) {
  void navigator.serviceWorker?.getRegistrations().then(rs => rs.forEach(r => void r.unregister())).catch(() => {});
  void globalThis.caches?.keys().then(ks => ks.forEach(k => void caches.delete(k))).catch(() => {});
} else if (import.meta.env.PROD) {
  import("./pwa").then(m => m.initPwa());
}

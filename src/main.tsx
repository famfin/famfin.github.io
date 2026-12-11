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
import { isNativeAndroid } from "./nativeBridge";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><App /></React.StrictMode>
);

// Service worker hanya didaftarkan di build produksi web/PWA (di Android native aset sudah di-bundle di APK/AAB).
if (import.meta.env.PROD && !isNativeAndroid()) {
  import("./pwa").then(m => m.initPwa());
}

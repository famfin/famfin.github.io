import { isNativeAndroid } from "./nativeBridge";

const GUARD = { famfinBackGuard: true } as const;
const hasGuard = () => (history.state as { famfinBackGuard?: boolean } | null)?.famfinBackGuard === true;
const pushGuard = () => { if (!hasGuard()) history.pushState(GUARD, ""); };

/**
 * Tombol Back browser/PWA: memakai handler yang sama dengan tombol Back APK.
 * Satu entri riwayat "penjaga" ditaruh di atas halaman. Saat Back ditekan, entri itu terlepas dan `onBack` dipanggil:
 * - true  (ada dialog/form/halaman yang bisa ditutup): penjaga dipasang lagi, pengguna tetap di aplikasi.
 * - false (sudah di Dashboard tanpa lapisan terbuka): keluar seperti biasa lewat history.back().
 * Di APK tidak dipakai (sudah ada plugin native).
 */
export function initWebBack(onBack: () => boolean): () => void {
  if (typeof window === "undefined" || isNativeAndroid()) return () => {};
  pushGuard();
  let timer: number | undefined;

  const onPop = () => {
    let handled = false;
    try { handled = onBack(); } catch (err) { console.error(err); }
    if (handled) { pushGuard(); return; }
    history.back();
    // Kalau tidak ada halaman sebelumnya (tab baru/PWA) kita tetap di sini: pasang penjaga lagi supaya Back berikutnya tetap berfungsi.
    timer = window.setTimeout(pushGuard, 250);
  };

  window.addEventListener("popstate", onPop);
  return () => {
    window.removeEventListener("popstate", onPop);
    if (timer !== undefined) window.clearTimeout(timer);
  };
}

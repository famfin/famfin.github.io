import { registerSW } from "virtual:pwa-register";
import { PWA_OFFLINE_READY, PWA_NEED_REFRESH, type PwaRefreshDetail } from "./pwa-events";

/**
 * Mode "prompt": versi baru TIDAK dipasang otomatis, supaya form yang sedang diisi tidak hilang
 * karena halaman tiba-tiba reload. App menampilkan tombol "Muat ulang" dan pengguna yang memutuskan.
 */
export function initPwa() {
  const updateSW = registerSW({
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent(PWA_OFFLINE_READY));
    },
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent<PwaRefreshDetail>(PWA_NEED_REFRESH, { detail: { update: () => void updateSW(true) } }));
    }
  });
}

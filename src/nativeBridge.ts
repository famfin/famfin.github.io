/**
 * Jembatan ringan ke runtime native Capacitor (Android).
 *
 * Sengaja membaca `window.Capacitor` (yang disuntikkan otomatis oleh WebView Capacitor) tanpa mengimpor paket
 * `@capacitor/*` di bundle web agar ukuran web/PWA di GitHub Pages tetap kecil dan test/build web tetap jalan
 * tanpa ketergantungan native.
 */

interface CapacitorAppPlugin {
  addListener: (
    eventName: "backButton",
    listenerFunc: (event: { canGoBack: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> }>;
  exitApp: () => Promise<void>;
}

interface CapacitorFilesystemPlugin {
  writeFile: (options: {
    path: string;
    data: string;
    directory: string;
    encoding?: string;
    recursive?: boolean;
  }) => Promise<{ uri: string }>;
  getUri: (options: { directory: string; path: string }) => Promise<{ uri: string }>;
}

interface CapacitorSharePlugin {
  share: (options: { title?: string; text?: string; url?: string; dialogTitle?: string }) => Promise<unknown>;
}

interface CapacitorSystemBarsPlugin {
  setStyle?: (options: { style: "DARK" | "LIGHT" | "DEFAULT" }) => Promise<void>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: CapacitorAppPlugin;
    Filesystem?: CapacitorFilesystemPlugin;
    Share?: CapacitorSharePlugin;
    SystemBars?: CapacitorSystemBarsPlugin;
  };
}

function getCapacitor(): CapacitorGlobal | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** True saat aplikasi berjalan di dalam container Android native (Capacitor), bukan browser/PWA biasa. */
export function isNativeAndroid(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === "android");
}

/**
 * Menyimpan file teks sementara ke direktori cache Android lalu membuka Share/Save sheet bawaan sistem.
 * Dipakai untuk Backup JSON dan Unduh CSV karena `<a download>` dengan `blob:` tidak bekerja andal di WebView Android.
 */
export async function shareNativeTextFile(
  filename: string,
  content: string,
  title: string
): Promise<"shared" | "cancelled"> {
  const plugins = getCapacitor()?.Plugins;
  const fs = plugins?.Filesystem;
  const share = plugins?.Share;
  if (!fs || !share) {
    throw new Error("Plugin penyimpanan/bagikan Android tidak tersedia.");
  }

  await fs.writeFile({
    path: filename,
    data: content,
    directory: "CACHE",
    encoding: "utf8",
    recursive: true
  });
  const { uri } = await fs.getUri({ directory: "CACHE", path: filename });

  try {
    await share.share({ title, url: uri, dialogTitle: title });
    return "shared";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err ?? "");
    if (/cancel/i.test(message) || (err as { name?: string } | null)?.name === "AbortError") {
      return "cancelled";
    }
    throw err;
  }
}

/**
 * Inisialisasi perilaku Android native:
 * - Menyesuaikan gaya ikon status bar agar terbaca di atas header terang FamFin.
 * - Menangani tombol Back fisik/gestur Android lewat callback `onBack()`.
 *   Jika `onBack()` mengembalikan `true`, navigasi/modal ditangani di dalam app; jika `false`, aplikasi keluar.
 */
export function initNativeAndroid(onBack: () => boolean): () => void {
  if (!isNativeAndroid()) return () => {};

  const plugins = getCapacitor()?.Plugins;
  try {
    void plugins?.SystemBars?.setStyle?.({ style: "LIGHT" });
  } catch {
    /* abaikan jika plugin belum siap */
  }

  let removed = false;
  let removeHandle: (() => Promise<void>) | undefined;

  const appPlugin = plugins?.App;
  if (appPlugin?.addListener) {
    void appPlugin.addListener("backButton", () => {
      if (onBack()) return;
      void appPlugin.exitApp();
    }).then(handle => {
      if (removed) void handle.remove();
      else removeHandle = handle.remove;
    });
  }

  return () => {
    removed = true;
    if (removeHandle) void removeHandle();
  };
}

/**
 * Jembatan ke runtime native Capacitor (Android).
 *
 * Plugin SELALU dimuat lewat `import()` paket npm-nya (yang memanggil `registerPlugin`) dan TIDAK PERNAH dibaca dari
 * `window.Capacitor.Plugins`. Objek di `Capacitor.Plugins` bisa sudah ada di APK sebelum paket di-import dan bentuknya
 * tidak dijamin sama dengan proxy resmi (mis. `addListener()` tidak mengembalikan Promise), yang membuat app crash
 * "addListener(...).then is not a function" dan tombol Bagikan gagal. Import dibuat dinamis (chunk terpisah) dan hanya
 * dijalankan di dalam container Android, jadi web/PWA di GitHub Pages tidak memuat kode Capacitor sama sekali.
 *
 * Deteksi platform (`isNativeAndroid`) tetap membaca `window.Capacitor` yang disuntikkan WebView native, tanpa import.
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

interface PluginMap {
  App: CapacitorAppPlugin;
  Filesystem: CapacitorFilesystemPlugin;
  Share: CapacitorSharePlugin;
  SystemBars: CapacitorSystemBarsPlugin;
}
type PluginName = keyof PluginMap;

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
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
 * PENTING: proxy plugin Capacitor tidak boleh dikembalikan langsung dari fungsi async / dilewatkan lewat Promise.
 * Promise mengecek `.then` pada nilainya dan proxy plugin melempar `"X.then()" is not implemented on android`.
 * Karena itu plugin selalu dibungkus objek `{ plugin }`.
 */
interface Loaded<K extends PluginName> { plugin: PluginMap[K] }

async function importPlugin<K extends PluginName>(name: K): Promise<Loaded<K>> {
  switch (name as PluginName) {
    case "Filesystem": return { plugin: (await import("@capacitor/filesystem")).Filesystem as unknown as PluginMap[K] };
    case "Share": return { plugin: (await import("@capacitor/share")).Share as unknown as PluginMap[K] };
    case "App": return { plugin: (await import("@capacitor/app")).App as unknown as PluginMap[K] };
    default: return { plugin: (await import("@capacitor/core")).SystemBars as unknown as PluginMap[K] };
  }
}

/** Muat paket plugin (sekaligus mendaftarkannya ke Capacitor). `undefined` kalau paketnya gagal dimuat. */
async function loadPlugin<K extends PluginName>(name: K): Promise<Loaded<K> | undefined> {
  try {
    return await importPlugin(name);
  } catch (err) {
    console.error(`Gagal memuat plugin Capacitor ${name}`, err);
    return undefined;
  }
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
  const [fsLoaded, shareLoaded] = await Promise.all([loadPlugin("Filesystem"), loadPlugin("Share")]);
  const fs = fsLoaded?.plugin;
  const share = shareLoaded?.plugin;
  if (!fs || !share) {
    throw new Error("Plugin penyimpanan/bagikan Android tidak tersedia di aplikasi ini.");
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

  let removed = false;
  let removeHandle: (() => unknown) | undefined;

  void loadPlugin("SystemBars").then(loaded => {
    if (!loaded || removed) return;
    try { void Promise.resolve(loaded.plugin.setStyle?.({ style: "LIGHT" })).catch(() => {}); } catch { /* abaikan jika plugin belum siap */ }
  });

  void loadPlugin("App").then(async loaded => {
    if (!loaded || removed) return;
    const appPlugin = loaded.plugin;
    if (typeof appPlugin.addListener !== "function") return;
    try {
      // Promise.resolve: tahan terhadap addListener yang mengembalikan Promise MAUPUN handle biasa `{ remove }`.
      const handle = await Promise.resolve(appPlugin.addListener("backButton", () => {
        if (onBack()) return;
        void Promise.resolve(appPlugin.exitApp()).catch(() => {});
      }));
      const remove = typeof handle?.remove === "function" ? () => handle.remove() : undefined;
      if (removed) void remove?.();
      else removeHandle = remove;
    } catch (err) {
      console.error("Gagal memasang listener tombol Back", err);
    }
  });

  return () => {
    removed = true;
    if (removeHandle) void Promise.resolve(removeHandle()).catch(() => {});
  };
}

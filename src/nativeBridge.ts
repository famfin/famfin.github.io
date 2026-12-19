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

interface CapacitorLocalNotificationsPlugin {
  checkPermissions: () => Promise<{ display?: string }>;
  requestPermissions: () => Promise<{ display?: string }>;
  getPending: () => Promise<{ notifications: Array<{ id: number }> }>;
  cancel: (options: { notifications: Array<{ id: number }> }) => Promise<void>;
  schedule: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      schedule: { at: Date; allowWhileIdle?: boolean };
      isExactNotification?: boolean;
      smallIcon?: string;
    }>;
  }) => Promise<unknown>;
}

interface PluginMap {
  App: CapacitorAppPlugin;
  LocalNotifications: CapacitorLocalNotificationsPlugin;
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
    case "LocalNotifications": return { plugin: (await import("@capacitor/local-notifications")).LocalNotifications as unknown as PluginMap[K] };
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
 * Menyimpan salinan auto-backup langsung ke folder `Documents/FamFin/` di Android tanpa membuka sheet Bagikan.
 * Mengembalikan URI file yang tersimpan.
 */
export async function writeNativeAutoBackup(filename: string, content: string): Promise<string> {
  const fsLoaded = await loadPlugin("Filesystem");
  const fs = fsLoaded?.plugin;
  if (!fs) throw new Error("Plugin penyimpanan Android tidak tersedia.");
  const path = `FamFin/${filename}`;
  const res = await fs.writeFile({
    path,
    data: content,
    directory: "DOCUMENTS",
    encoding: "utf8",
    recursive: true
  });
  return res.uri;
}

export type NativeNotificationPermission = "granted" | "denied" | "default" | "unsupported";

function mapPermission(display: string | undefined): NativeNotificationPermission {
  if (display === "granted") return "granted";
  if (display === "denied") return "denied";
  return "default";
}

/** Status izin notifikasi Android (termasuk POST_NOTIFICATIONS di Android 13+). Tidak memunculkan dialog. */
export async function checkNativeNotificationPermission(): Promise<NativeNotificationPermission> {
  const loaded = await loadPlugin("LocalNotifications");
  if (!loaded) return "unsupported";
  try {
    return mapPermission((await loaded.plugin.checkPermissions())?.display);
  } catch {
    return "unsupported";
  }
}

/** Minta izin notifikasi Android lewat dialog sistem. */
export async function requestNativeNotificationPermission(): Promise<NativeNotificationPermission> {
  const loaded = await loadPlugin("LocalNotifications");
  if (!loaded) return "unsupported";
  try {
    return mapPermission((await loaded.plugin.requestPermissions())?.display);
  } catch {
    return "unsupported";
  }
}

export interface NativeReminder { id: number; title: string; body: string; at: Date }

async function replaceNow(items: NativeReminder[]): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  const loaded = await loadPlugin("LocalNotifications");
  if (!loaded) return false;
  const ln = loaded.plugin;
  try {
    const pending = await ln.getPending();
    if (pending?.notifications?.length) {
      await ln.cancel({ notifications: pending.notifications.map(n => ({ id: n.id })) });
    }
    if (items.length === 0) return true;
    // Jangan jadwalkan tanpa izin: schedule() versi 8.3+ akan memunculkan dialog izin sendiri di tempat yang tidak diharapkan.
    if ((await ln.checkPermissions())?.display !== "granted") return false;
    await ln.schedule({
      notifications: items.map(i => ({
        id: i.id,
        title: i.title,
        body: i.body,
        schedule: { at: i.at, allowWhileIdle: true },
        // Alarm tidak-exact: tidak butuh izin SCHEDULE_EXACT_ALARM (yang membuka layar pengaturan dan dibatasi Play Store).
        isExactNotification: false,
        smallIcon: "ic_stat_famfin"
      }))
    });
    return true;
  } catch (err) {
    console.error("Gagal menjadwalkan pengingat Android", err);
    return false;
  }
}

let reminderQueue: Promise<unknown> = Promise.resolve();

/**
 * Mengganti SEMUA notifikasi terjadwal dengan `items` (daftar kosong = batalkan semuanya).
 * Panggilan diserialkan supaya dua sinkronisasi beruntun tidak saling menyisip (cancel lalu schedule ganda).
 * Mengembalikan `true` jika jadwal berhasil diterapkan; `false` jika bukan Android, plugin gagal, atau izin belum diberikan.
 */
export function replaceNativeReminders(items: NativeReminder[]): Promise<boolean> {
  const run = reminderQueue.then(() => replaceNow(items), () => replaceNow(items));
  reminderQueue = run.catch(() => undefined);
  return run;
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

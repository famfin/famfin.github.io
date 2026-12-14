import { db } from "./db";
import { APP_NAME, BACKUP_VERSION, parseBackupFull } from "./backupSchema";
import { getPeriodStartDay, setPeriodStartDay, todayLocal } from "./dateUtils";
import { markBackupDone } from "./storage";
import { isNativeAndroid, shareNativeTextFile } from "./nativeBridge";
import { PassphraseRequiredError, decryptBackup, encryptBackup, isEncryptedBackup } from "./backupCrypto";

// Tabel yang ikut backup. `snapshots` sengaja tidak termasuk.
const dataTables = () => [db.accounts, db.categories, db.transactions, db.budgetItems, db.recurringRules, db.savingsGoals, db.debts, db.debtPayments];

/** Data sekarang + pengaturan perangkat dalam format file backup (pembacaan satu transaksi supaya konsisten). */
async function currentPayload() {
  const data = await db.transaction("r", dataTables(), async () => ({
    accounts: await db.accounts.toArray(),
    categories: await db.categories.toArray(),
    transactions: await db.transactions.toArray(),
    budgetItems: await db.budgetItems.toArray(),
    recurringRules: await db.recurringRules.toArray(),
    savingsGoals: await db.savingsGoals.toArray(),
    debts: await db.debts.toArray(),
    debtPayments: await db.debtPayments.toArray()
  }));
  return {
    app: APP_NAME,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: { periodStartDay: getPeriodStartDay() },
    data
  };
}

/**
 * Isi file backup + namanya. Dienkripsi SEBELUM menyentuh Blob/unduhan/share; kalau enkripsi gagal
 * (mis. password terlalu pendek) tidak ada file yang keluar.
 */
async function buildBackupFile(passphrase?: string, iterations?: number) {
  const payload = await currentPayload();
  const plain = JSON.stringify(payload, null, 2);
  const body = passphrase ? await encryptBackup(plain, passphrase, iterations) : plain;
  return { body, filename: `famfin-backup-${todayLocal()}${passphrase ? "-terenkripsi" : ""}.json` };
}

/** Android (APK): `<a download>` dengan blob tidak jalan di WebView, jadi file dikirim ke menu Simpan/Bagikan sistem. */
async function nativeShareBackup(body: string, filename: string): Promise<boolean> {
  try {
    return (await shareNativeTextFile(filename, body, "Backup FamFin")) === "shared";
  } catch (err) {
    console.error(err);
    const reason = (err instanceof Error ? err.message : String(err ?? "")).trim().slice(0, 160);
    throw new Error(`Gagal membuka menu Simpan/Bagikan Android${reason ? ` (${reason})` : ""}. Coba lagi, atau perbarui aplikasi.`);
  }
}

/**
 * Mengunduh backup. Mengembalikan waktu backup (dicatat saat unduhan dipicu — browser tidak bisa memastikan file benar-benar tersimpan),
 * atau `null` kalau di Android pengguna menutup menu tanpa memilih tujuan.
 */
export async function exportBackup(passphrase?: string, iterations?: number): Promise<Date | null> {
  const { body, filename } = await buildBackupFile(passphrase, iterations);
  if (isNativeAndroid()) return (await nativeShareBackup(body, filename)) ? markBackupDone() : null;
  const blob = new Blob([body], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return markBackupDone();
}

// Web Share di Chromium hanya meloloskan ekstensi/MIME dari daftar putih (.txt, .csv, .pdf, gambar, dll.); .json / application/json
// ditolak dengan NotAllowedError walau share() dipanggil tepat di klik. Karena itu file dibagikan sebagai teks biasa dengan nama
// `*.json.txt`: isinya JSON yang sama persis. Restore menerima .txt dan .json, jadi pengguna tidak perlu mengganti nama.
function shareableFile(body: string, filename: string): File | null {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return null;
  try {
    const file = new File([body], `${filename}.txt`, { type: "text/plain" });
    if (navigator.canShare({ files: [file] })) return file;
  } catch { /* canShare bisa melempar untuk masukan yang tak dikenal: anggap tidak bisa */ }
  return null;
}

/** Apakah browser ini bisa membagikan file backup lewat menu Bagikan (Web Share). Dipakai untuk menampilkan tombolnya. */
export function canShareBackupFiles(): boolean {
  if (isNativeAndroid()) return true;
  return shareableFile("{}", "famfin-backup.json") !== null;
}

/**
 * Membuka menu Bagikan sistem dengan file backup (Drive, WhatsApp, email, dll.), tanpa login atau skrip pihak ketiga.
 * Mengembalikan waktu backup, atau `null` kalau pengguna menutup menu tanpa memilih tujuan (tidak dihitung sebagai backup).
 * Waktu backup dicatat setelah menu selesai; browser tidak bisa memastikan aplikasi tujuan benar-benar menyimpan file-nya.
 */
/** File backup yang sudah dibangun duluan supaya klik "Bagikan" bisa langsung memanggil navigator.share() tanpa await di depannya. */
export type PreparedShare = { file: File; passphrase: string; builtAt: number };

/** Bangun file backup (termasuk enkripsi) di background. null di APK atau kalau browser tidak bisa share file. */
export async function prepareShare(passphrase?: string, iterations?: number): Promise<PreparedShare | null> {
  if (isNativeAndroid()) return null;
  const { body, filename } = await buildBackupFile(passphrase, iterations);
  const file = shareableFile(body, filename);
  return file ? { file, passphrase: passphrase ?? "", builtAt: Date.now() } : null;
}

/**
 * Membuka menu share dengan file yang sudah jadi. PENTING: jangan ada `await` sebelum navigator.share() di fungsi ini,
 * dan pemanggilnya juga tidak boleh await apa pun sebelum memanggilnya, supaya masih di dalam user activation dari klik.
 */
export async function sharePrepared(prepared: PreparedShare): Promise<Date | null> {
  try {
    await navigator.share({ files: [prepared.file], title: "Backup FamFin" });
  } catch (err) {
    // Dibaca langsung dari `name`: DOMException tidak selalu lolos `instanceof Error` di semua lingkungan.
    const raw = (err as { name?: unknown } | null | undefined)?.name;
    const name = typeof raw === "string" ? raw : "";
    if (name === "AbortError") return null;
    if (name === "NotAllowedError") {
      throw new Error("Browser menolak membuka menu Bagikan [NotAllowedError]. Bisa karena izin klik sudah kedaluwarsa atau browser memblokir jenis file ini. Pakai Download backup.");
    }
    throw new Error(`Gagal membuka menu Bagikan${name ? ` [${name}]` : ""}. Pakai Download backup.`);
  }
  return markBackupDone();
}

/**
 * Membuka menu Bagikan sistem dengan file backup (Drive, WhatsApp, email, dll.), tanpa login atau skrip pihak ketiga.
 * Mengembalikan waktu backup, atau `null` kalau pengguna menutup menu tanpa memilih tujuan (tidak dihitung sebagai backup).
 * Jalur ini membangun file dulu baru share, jadi di web bisa kena batas user activation; UI web memakai prepareShare + sharePrepared.
 */
export async function shareBackup(passphrase?: string, iterations?: number): Promise<Date | null> {
  const { body, filename } = await buildBackupFile(passphrase, iterations);
  if (isNativeAndroid()) return (await nativeShareBackup(body, filename)) ? markBackupDone() : null;
  const file = shareableFile(body, filename);
  if (!file) throw new Error("Browser ini tidak mendukung Bagikan file. Pakai Download backup.");
  return sharePrepared({ file, passphrase: passphrase ?? "", builtAt: Date.now() });
}

/** Backup terenkripsi tanpa `passphrase` melempar PassphraseRequiredError; password salah melempar WrongPassphraseError. */
export async function importBackup(file: File, passphrase?: string) {
  let text = await file.text();
  if (isEncryptedBackup(text)) {
    if (!passphrase) throw new PassphraseRequiredError();
    text = await decryptBackup(text, passphrase);
  }
  await applyBackup(text);
}

/**
 * Mengganti seluruh data dengan isi backup. Urutannya penting:
 * 1. validasi penuh SEBELUM menyentuh database (file rusak tidak menghapus apa pun),
 * 2. simpan salinan data sekarang ke `snapshots` di transaksi yang sama (kalau salah satu langkah gagal, semuanya batal),
 * 3. baru kosongkan dan isi ulang.
 * Pengaturan periode hanya diubah kalau backup membawanya (backup lama tidak).
 */
async function applyBackup(text: string) {
  const { data, settings } = parseBackupFull(text);
  const { accounts, categories, transactions, budgetItems, recurringRules, savingsGoals, debts, debtPayments } = data;
  await db.transaction("rw", [...dataTables(), db.snapshots], async () => {
    const before = await currentPayload();
    await db.snapshots.put({
      id: "last",
      createdAt: new Date(),
      json: JSON.stringify(before),
      transactionCount: before.data.transactions.length
    });
    await db.accounts.clear();
    await db.categories.clear();
    await db.transactions.clear();
    await db.budgetItems.clear();
    await db.recurringRules.clear();
    await db.savingsGoals.clear();
    await db.debts.clear();
    await db.debtPayments.clear();
    await db.accounts.bulkAdd(accounts);
    await db.categories.bulkAdd(categories);
    await db.transactions.bulkAdd(transactions);
    await db.budgetItems.bulkAdd(budgetItems);
    await db.recurringRules.bulkAdd(recurringRules);
    await db.savingsGoals.bulkAdd(savingsGoals);
    await db.debts.bulkAdd(debts);
    await db.debtPayments.bulkAdd(debtPayments);
  });
  if (settings.periodStartDay !== undefined) setPeriodStartDay(settings.periodStartDay);
}

export interface SnapshotInfo { createdAt: Date; transactionCount: number }

/** Info salinan otomatis terakhir (dibuat sebelum restore), atau null kalau belum ada. */
export async function getSnapshotInfo(): Promise<SnapshotInfo | null> {
  const snap = await db.snapshots.get("last");
  return snap ? { createdAt: snap.createdAt, transactionCount: snap.transactionCount } : null;
}

/**
 * Mengembalikan data ke salinan sebelum restore terakhir. Data yang sedang dipakai juga disimpan sebagai salinan baru,
 * jadi langkah ini bisa dibalik lagi (saling tukar). Hanya satu tingkat.
 */
export async function restoreSnapshot() {
  const snap = await db.snapshots.get("last");
  if (!snap) throw new Error("Belum ada salinan otomatis untuk dipulihkan.");
  await applyBackup(snap.json);
}

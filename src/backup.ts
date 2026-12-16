import { db } from "./db";
import { APP_NAME, BACKUP_VERSION, parseBackupFull } from "./backupSchema";
import { getPeriodStartDay, setPeriodStartDay, todayLocal } from "./dateUtils";
import { markBackupDone } from "./storage";
import { isNativeAndroid, shareNativeTextFile, writeNativeAutoBackup } from "./nativeBridge";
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
async function readBackupText(file: File, passphrase?: string): Promise<string> {
  let text = await file.text();
  if (isEncryptedBackup(text)) {
    if (!passphrase) throw new PassphraseRequiredError();
    text = await decryptBackup(text, passphrase);
  }
  return text;
}

export async function importBackup(file: File, passphrase?: string) {
  const text = await readBackupText(file, passphrase);
  await applyBackup(text);
}

export interface MergeResult {
  addedTransactions: number;
  updatedTransactions: number;
  addedAccounts: number;
  addedCategories: number;
  addedBudgets: number;
  addedRules: number;
  addedGoals: number;
  addedDebts: number;
  addedPayments: number;
}

/**
 * Menggabungkan isi file backup ke data perangkat saat ini tanpa menimpa seluruh database (cocok untuk sinkronisasi keluarga).
 * Tetap memvalidasi penuh sebelum menyentuh DB dan menyimpan salinan otomatis ke `snapshots` supaya bisa di-Urungkan.
 */
export async function mergeBackup(file: File, passphrase?: string): Promise<MergeResult> {
  const text = await readBackupText(file, passphrase);
  const { data } = parseBackupFull(text);

  const stats: MergeResult = {
    addedTransactions: 0,
    updatedTransactions: 0,
    addedAccounts: 0,
    addedCategories: 0,
    addedBudgets: 0,
    addedRules: 0,
    addedGoals: 0,
    addedDebts: 0,
    addedPayments: 0
  };

  await db.transaction("rw", [...dataTables(), db.snapshots], async () => {
    const before = await currentPayload();
    await db.snapshots.put({
      id: "last",
      createdAt: new Date(),
      json: JSON.stringify(before),
      transactionCount: before.data.transactions.length
    });

    const curAccounts = new Map(before.data.accounts.map(a => [a.id, a]));
    const newAccounts = data.accounts.filter(a => !curAccounts.has(a.id));
    if (newAccounts.length) {
      await db.accounts.bulkAdd(newAccounts);
      stats.addedAccounts = newAccounts.length;
    }

    const curCategories = new Map(before.data.categories.map(c => [c.id, c]));
    const newCategories = data.categories.filter(c => !curCategories.has(c.id));
    if (newCategories.length) {
      await db.categories.bulkAdd(newCategories);
      stats.addedCategories = newCategories.length;
    }

    const curTx = new Map(before.data.transactions.map(t => [t.id, t]));
    const txToAdd: typeof data.transactions = [];
    const txToUpdate: typeof data.transactions = [];
    for (const tx of data.transactions) {
      const existing = curTx.get(tx.id);
      if (!existing) txToAdd.push(tx);
      else if (tx.updatedAt.getTime() > existing.updatedAt.getTime()) txToUpdate.push(tx);
    }
    if (txToAdd.length) {
      await db.transactions.bulkAdd(txToAdd);
      stats.addedTransactions = txToAdd.length;
    }
    if (txToUpdate.length) {
      await db.transactions.bulkPut(txToUpdate);
      stats.updatedTransactions = txToUpdate.length;
    }

    const curBudgetIds = new Set(before.data.budgetItems.map(b => b.id));
    const curBudgetKeys = new Set(before.data.budgetItems.map(b => `${b.month}|${b.categoryId}`));
    const newBudgets = [];
    for (const b of data.budgetItems) {
      const key = `${b.month}|${b.categoryId}`;
      if (curBudgetIds.has(b.id) || curBudgetKeys.has(key)) continue;
      curBudgetIds.add(b.id);
      curBudgetKeys.add(key);
      newBudgets.push(b);
    }
    if (newBudgets.length) {
      await db.budgetItems.bulkAdd(newBudgets);
      stats.addedBudgets = newBudgets.length;
    }

    const curRuleIds = new Set(before.data.recurringRules.map(r => r.id));
    const newRules = data.recurringRules.filter(r => !curRuleIds.has(r.id));
    if (newRules.length) {
      await db.recurringRules.bulkAdd(newRules);
      stats.addedRules = newRules.length;
    }

    const curGoalIds = new Set(before.data.savingsGoals.map(g => g.id));
    const activeGoalAccounts = new Set(before.data.savingsGoals.filter(g => g.status === "active").map(g => g.accountId));
    const newGoals = [];
    for (const g of data.savingsGoals) {
      if (curGoalIds.has(g.id)) continue;
      if (g.status === "active" && activeGoalAccounts.has(g.accountId)) continue;
      if (g.status === "active") activeGoalAccounts.add(g.accountId);
      newGoals.push(g);
    }
    if (newGoals.length) {
      await db.savingsGoals.bulkAdd(newGoals);
      stats.addedGoals = newGoals.length;
    }

    const curDebts = new Map(before.data.debts.map(d => [d.id, d]));
    const newDebts = data.debts.filter(d => !curDebts.has(d.id));
    if (newDebts.length) {
      await db.debts.bulkAdd(newDebts);
      for (const d of newDebts) curDebts.set(d.id, d);
      stats.addedDebts = newDebts.length;
    }

    const curPayIds = new Set(before.data.debtPayments.map(p => p.id));
    const paidByDebt = new Map<string, number>();
    for (const p of before.data.debtPayments) {
      paidByDebt.set(p.debtId, (paidByDebt.get(p.debtId) ?? 0) + p.amount);
    }
    const newPayments = [];
    for (const p of data.debtPayments) {
      if (curPayIds.has(p.id)) continue;
      const debt = curDebts.get(p.debtId);
      if (!debt) continue;
      const paid = paidByDebt.get(p.debtId) ?? 0;
      if (paid + p.amount > debt.principal) continue;
      paidByDebt.set(p.debtId, paid + p.amount);
      newPayments.push(p);
    }
    if (newPayments.length) {
      await db.debtPayments.bulkAdd(newPayments);
      stats.addedPayments = newPayments.length;
    }
  });

  return stats;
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

/**
 * Menyimpan salinan auto-backup lokal:
 * - Di APK Android: menulis langsung ke `Documents/FamFin/famfin-auto-backup.json` tanpa dialog Share.
 * - Di browser desktop yang mendukung File System Access API (`showSaveFilePicker`): membuka pemilih lokasi simpan langsung.
 */
export async function saveAutoBackupToDevice(passphrase?: string): Promise<Date | null> {
  const { body, filename } = await buildBackupFile(passphrase);
  if (isNativeAndroid()) {
    await writeNativeAutoBackup("famfin-auto-backup.json", body);
    return markBackupDone();
  }
  const picker = (window as unknown as {
    showSaveFilePicker?: (opts: { suggestedName: string; types: Array<{ description: string; accept: Record<string, string[]> }> }) => Promise<{
      createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
    }>;
  }).showSaveFilePicker;
  if (typeof picker !== "function") return null;
  try {
    const handle = await picker({
      suggestedName: filename,
      types: [{ description: "FamFin Backup JSON", accept: { "application/json": [".json"] } }]
    });
    const writable = await handle.createWritable();
    await writable.write(body);
    await writable.close();
    return markBackupDone();
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "AbortError") return null;
    throw err;
  }
}

/** Auto-backup senyap saat APK Android masuk ke latar belakang (hanya menulis jika ada data). */
export async function runSilentAndroidAutoBackup(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  const count = await db.transactions.count();
  if (count === 0) return false;
  const { body } = await buildBackupFile();
  await writeNativeAutoBackup("famfin-auto-backup.json", body);
  markBackupDone();
  return true;
}

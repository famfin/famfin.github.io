import { db } from "./db";
import { APP_NAME, BACKUP_VERSION, parseBackupFull } from "./backupSchema";
import { getPeriodStartDay, setPeriodStartDay, todayLocal } from "./dateUtils";
import { markBackupDone } from "./storage";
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

/** Mengunduh backup. Mengembalikan waktu backup (dicatat saat unduhan dipicu — browser tidak bisa memastikan file benar-benar tersimpan). */
export async function exportBackup(passphrase?: string, iterations?: number): Promise<Date> {
  const payload = await currentPayload();
  // Dienkripsi SEBELUM menyentuh Blob/unduhan; kalau enkripsi gagal (mis. password terlalu pendek) tidak ada file yang terunduh.
  const plain = JSON.stringify(payload, null, 2);
  const body = passphrase ? await encryptBackup(plain, passphrase, iterations) : plain;
  const blob = new Blob([body], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `famfin-backup-${todayLocal()}${passphrase ? "-terenkripsi" : ""}.json`;
  a.click();
  URL.revokeObjectURL(url);
  return markBackupDone();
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

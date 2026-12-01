import { db } from "./db";
import { APP_NAME, BACKUP_VERSION, parseBackup } from "./backupSchema";
import { todayLocal } from "./dateUtils";
import { markBackupDone } from "./storage";
import { PassphraseRequiredError, decryptBackup, encryptBackup, isEncryptedBackup } from "./backupCrypto";

/** Mengunduh backup. Mengembalikan waktu backup (dicatat saat unduhan dipicu — browser tidak bisa memastikan file benar-benar tersimpan). */
export async function exportBackup(passphrase?: string, iterations?: number): Promise<Date> {
  const payload = {
    app: APP_NAME,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      accounts: await db.accounts.toArray(),
      categories: await db.categories.toArray(),
      transactions: await db.transactions.toArray(),
      budgetItems: await db.budgetItems.toArray(),
      recurringRules: await db.recurringRules.toArray(),
      savingsGoals: await db.savingsGoals.toArray(),
      debts: await db.debts.toArray(),
      debtPayments: await db.debtPayments.toArray()
    }
  };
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
  // Validasi penuh SEBELUM menyentuh database, supaya file rusak tidak menghapus data yang ada.
  const { accounts, categories, transactions, budgetItems, recurringRules, savingsGoals, debts, debtPayments } = parseBackup(text);
  await db.transaction("rw", [db.accounts, db.categories, db.transactions, db.budgetItems, db.recurringRules, db.savingsGoals, db.debts, db.debtPayments], async () => {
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
}

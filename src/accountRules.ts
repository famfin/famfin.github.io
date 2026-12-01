import { formatRupiah, type Account, type AccountType, type SavingsGoal, type Transaction } from "./db";

export const ACCOUNT_TYPES: AccountType[] = ["cash", "bank", "ewallet"];
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  cash: "Tunai",
  bank: "Bank",
  ewallet: "E-wallet"
};

export interface AccountInput {
  name: string;
  type: string;
  initialBalance: string;
}
export interface ParsedAccount {
  name: string;
  type: AccountType;
  initialBalance: number;
}
export type ParseResult = { ok: true; value: ParsedAccount } | { ok: false; error: string };

const fail = (error: string): ParseResult => ({ ok: false, error });

/** Validasi isian form rekening. `existing` = semua rekening (termasuk yang diarsipkan). */
export function parseAccountInput(input: AccountInput, existing: Account[], editingId?: string): ParseResult {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) return fail("Nama rekening wajib diisi.");
  if (name.length > 40) return fail("Nama rekening maksimal 40 karakter.");
  if (!ACCOUNT_TYPES.includes(input.type as AccountType)) return fail("Jenis rekening tidak valid.");

  const raw = input.initialBalance.trim();
  if (raw !== "" && !/^\d+$/.test(raw)) return fail("Saldo awal harus bilangan bulat rupiah (0 atau lebih), tanpa titik atau koma.");
  const initialBalance = raw === "" ? 0 : Number(raw);
  if (!Number.isSafeInteger(initialBalance)) return fail("Saldo awal terlalu besar.");

  const clash = existing.some(a => a.id !== editingId && a.name.toLowerCase() === name.toLowerCase());
  if (clash) return fail(`Sudah ada rekening bernama "${name}".`);

  return { ok: true, value: { name, type: input.type as AccountType, initialBalance } };
}

/**
 * Rekening hanya boleh diarsipkan kalau saldonya nol dan masih ada rekening aktif lain.
 * Ini menjaga "Total saldo" (hanya rekening aktif) tetap sama dengan total sebenarnya.
 */
export function archiveBlocker(account: { id?: string; balance: number }, allAccounts: Account[], goals: SavingsGoal[] = []): string | null {
  if (allAccounts.filter(a => a.isActive).length <= 1) return "Minimal harus ada satu rekening aktif.";
  const goal = goals.find(g => g.status === "active" && g.accountId === account.id);
  if (goal) return `Rekening ini dipakai target tabungan "${goal.name}". Selesaikan atau hapus targetnya dulu.`;
  if (account.balance !== 0) {
    return `Saldo rekening masih ${formatRupiah(account.balance)}. Transfer dulu sampai nol sebelum diarsipkan.`;
  }
  return null;
}

/**
 * Transaksi tidak boleh dipulihkan/diedit kalau rekeningnya sedang diarsipkan
 * (saldo rekening arsip harus tetap nol).
 */
export function restoreBlocker(
  tx: Pick<Transaction, "accountId" | "toAccountId">,
  accounts: Account[],
  action: "memulihkan" | "mengedit" | "mengembalikan" = "memulihkan"
): string | null {
  for (const id of [tx.accountId, tx.toAccountId]) {
    if (!id) continue;
    const acc = accounts.find(a => a.id === id);
    if (!acc) return "Rekening untuk transaksi ini sudah tidak ada.";
    if (!acc.isActive) return `Aktifkan kembali rekening "${acc.name}" dulu sebelum ${action} transaksi ini.`;
  }
  return null;
}

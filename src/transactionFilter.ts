import { dateInputValue } from "./dateUtils";
import type { Account, Category, Transaction, TransactionType } from "./db";

export const TX_PAGE_SIZE = 50;

export interface TxFilter {
  query: string;
  type: "all" | TransactionType;
  /** Cocok dengan rekening asal ATAU rekening tujuan (transfer). "" = semua. */
  accountId: string;
  categoryId: string;
  /** yyyy-MM-dd, inklusif, tanggal lokal. "" = tidak dibatasi. */
  from: string;
  to: string;
}

export const EMPTY_FILTER: TxFilter = { query: "", type: "all", accountId: "", categoryId: "", from: "", to: "" };

export const isFilterActive = (f: TxFilter) =>
  f.query.trim() !== "" || f.type !== "all" || f.accountId !== "" || f.categoryId !== "" || f.from !== "" || f.to !== "";

/** Pesan error kalau rentang tanggal terbalik; null kalau aman. Rentang terbalik menghasilkan daftar kosong. */
export const dateRangeError = (f: TxFilter): string | null =>
  f.from && f.to && f.from > f.to ? "Tanggal akhir lebih awal dari tanggal awal." : null;

/** Kalau pencarian berupa angka (boleh "Rp", titik ribuan, spasi), kembalikan digitnya untuk dicocokkan ke nominal. */
function amountQuery(raw: string): string | null {
  const digits = raw.trim().replace(/^rp\.?\s*/i, "").replace(/[.\s]/g, "");
  return /^\d+$/.test(digits) ? digits : null;
}

export function filterTransactions(
  txs: Transaction[],
  f: TxFilter,
  accounts: Account[],
  categories: Category[]
): Transaction[] {
  if (dateRangeError(f)) return [];
  const q = f.query.trim().toLowerCase();
  const digits = q ? amountQuery(q) : null;
  const accountName = new Map(accounts.map(a => [a.id, a.name.toLowerCase()]));
  const categoryName = new Map(categories.map(c => [c.id, c.name.toLowerCase()]));

  return txs.filter(t => {
    if (f.type !== "all" && t.type !== f.type) return false;
    if (f.accountId && t.accountId !== f.accountId && t.toAccountId !== f.accountId) return false;
    if (f.categoryId && t.categoryId !== f.categoryId) return false;
    if (f.from || f.to) {
      const day = dateInputValue(t.date);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
    }
    if (q) {
      const haystack = [
        t.description,
        t.categoryId ? categoryName.get(t.categoryId) : "",
        accountName.get(t.accountId),
        t.toAccountId ? accountName.get(t.toAccountId) : ""
      ].join("\n").toLowerCase();
      const textHit = haystack.includes(q);
      const amountHit = digits !== null && String(t.amount).includes(digits);
      if (!textHit && !amountHit) return false;
    }
    return true;
  });
}

/** Total masuk/keluar dari daftar hasil. Transfer tidak dihitung (bukan arus kas). */
export function summarizeTransactions(txs: Transaction[]) {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.type === "income") income += t.amount;
    else if (t.type === "expense") expense += t.amount;
  }
  return { count: txs.length, income, expense };
}

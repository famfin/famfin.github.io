import type { Account, Category, Transaction } from "./db";
import { dateInputValue } from "./dateUtils";

export interface TransactionFormValues {
  type: "income" | "expense" | "transfer";
  date: string; // yyyy-MM-dd dari <input type="date">
  amount: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  description: string;
}

export interface ParsedTransaction {
  type: Transaction["type"];
  date: Date;
  amount: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  description: string;
}

export type TransactionParseResult = { ok: true; value: ParsedTransaction } | { ok: false; error: string };

const fail = (error: string): TransactionParseResult => ({ ok: false, error });

/** Validasi form transaksi (dipakai untuk tambah dan edit). Hanya rekening aktif yang boleh dipakai. */
export function parseTransactionInput(v: TransactionFormValues, accounts: Account[], categories: Category[], keepCategoryId?: string): TransactionParseResult {
  const rawAmount = v.amount.trim();
  if (!/^\d+$/.test(rawAmount)) return fail("Nominal harus bilangan bulat rupiah lebih dari 0.");
  const amount = Number(rawAmount);
  if (!Number.isSafeInteger(amount) || amount <= 0) return fail("Nominal harus bilangan bulat rupiah lebih dari 0.");

  // Jam 12:00 lokal supaya tanggal tidak bergeser oleh selisih zona waktu.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? new Date(`${v.date}T12:00:00`) : new Date(NaN);
  // JS menggeser tanggal mustahil secara diam-diam (31 Feb -> 3 Mar), jadi hasilnya harus kembali ke string yang sama.
  if (Number.isNaN(date.getTime()) || dateInputValue(date) !== v.date) return fail("Tanggal tidak valid.");

  const isActive = (id: string) => accounts.some(a => a.id === id && a.isActive);
  if (!isActive(v.accountId)) return fail("Pilih rekening yang aktif.");

  const description = v.description.trim() || (v.type === "transfer" ? "Transfer antar rekening" : "Transaksi");

  if (v.type === "transfer") {
    if (!v.toAccountId || v.toAccountId === v.accountId) return fail("Pilih rekening tujuan yang berbeda.");
    if (!isActive(v.toAccountId)) return fail("Rekening tujuan harus aktif.");
    return { ok: true, value: { type: "transfer", date, amount, accountId: v.accountId, toAccountId: v.toAccountId, description } };
  }

  const category = categories.find(c => c.id === v.categoryId);
  if (!category) return fail("Pilih kategori transaksi.");
  if (category.type !== v.type) return fail("Kategori tidak sesuai dengan jenis transaksi.");
  // Kategori arsip hanya boleh bertahan di transaksi yang memang sudah memakainya (edit), bukan dipilih baru.
  if (!category.isActive && category.id !== keepCategoryId) return fail("Kategori ini sudah diarsipkan. Pilih kategori lain.");
  return { ok: true, value: { type: v.type, date, amount, accountId: v.accountId, categoryId: category.id, description } };
}

/**
 * Bangun record utuh. Dipakai dengan db.put() sehingga field lama yang tidak relevan
 * (misalnya categoryId setelah expense diubah jadi transfer) ikut hilang, bukan tertinggal.
 */
export interface TransactionMeta {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  /** Tautan ke tagihan rutin. Harus dibawa ulang saat edit (record dibangun dari nol), kalau tidak tautannya hilang. */
  recurringId?: string;
  recurringDue?: string;
  recurringPrevPaidAt?: string;
}

export function buildTransaction(v: ParsedTransaction, meta: TransactionMeta): Transaction {
  return {
    id: meta.id,
    date: v.date,
    type: v.type,
    amount: v.amount,
    accountId: v.accountId,
    ...(v.type === "transfer" ? { toAccountId: v.toAccountId } : { categoryId: v.categoryId }),
    description: v.description,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    ...(meta.recurringId ? { recurringId: meta.recurringId } : {}),
    ...(meta.recurringId && meta.recurringDue ? { recurringDue: meta.recurringDue } : {}),
    ...(meta.recurringId && meta.recurringPrevPaidAt ? { recurringPrevPaidAt: meta.recurringPrevPaidAt } : {})
  };
}

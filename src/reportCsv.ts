import type { Account, Category, Transaction } from "./db";
import { isNativeAndroid, shareNativeTextFile } from "./nativeBridge";
import { dateInputValue, monthKeyLocal } from "./dateUtils";

const TYPE_LABEL: Record<Transaction["type"], string> = { income: "Pemasukan", expense: "Pengeluaran", transfer: "Transfer" };

/**
 * Sel teks yang diawali = + - @ bisa dibaca Excel/Sheets sebagai rumus. Diberi awalan ' supaya tetap teks.
 * Tanda kutip/titik koma/baris baru di-escape sesuai aturan CSV.
 */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * CSV transaksi satu periode (tanpa transaksi di sampah), urut tanggal. Pemisah titik koma karena Excel dengan regional
 * Indonesia memakai itu; Google Sheets mendeteksinya otomatis. Nominal angka polos tanpa titik ribuan.
 */
export function buildPeriodCsv(month: string, categories: Category[], accounts: Pick<Account, "id" | "name">[], transactions: Transaction[]): string {
  const catName = (id?: string) => (id ? categories.find(c => c.id === id)?.name ?? "" : "");
  const accName = (id?: string) => (id ? accounts.find(a => a.id === id)?.name ?? "" : "");
  const rows = transactions
    .filter(t => !t.deletedAt && monthKeyLocal(t.date) === month)
    .sort((a, b) => a.date.getTime() - b.date.getTime() || a.createdAt.getTime() - b.createdAt.getTime());
  const lines = [["Tanggal", "Jenis", "Kategori", "Rekening", "Rekening tujuan", "Keterangan", "Nominal"].join(";")];
  for (const t of rows) {
    lines.push([
      dateInputValue(t.date), TYPE_LABEL[t.type], cell(catName(t.categoryId)), cell(accName(t.accountId)),
      cell(accName(t.toAccountId)), cell(t.description), String(Math.round(t.amount))
    ].join(";"));
  }
  return lines.join("\r\n") + "\r\n";
}

/**
 * Unduh teks sebagai file CSV (UTF-8 dengan BOM supaya Excel membaca huruf Indonesia dengan benar).
 * Di Android (APK) dikirim ke menu Simpan/Bagikan sistem. Mengembalikan false kalau menu ditutup tanpa memilih tujuan.
 */
export async function downloadCsv(filename: string, csv: string): Promise<boolean> {
  if (isNativeAndroid()) return (await shareNativeTextFile(filename, "\uFEFF" + csv, "Laporan FamFin")) === "shared";
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

import type { Category, Transaction } from "./db";
import { monthKeyLocal } from "./dateUtils";
import { shiftMonth } from "./budgetRules";

export interface MonthTotals { month: string; income: number; expense: number; net: number }

/** Kelompokkan sekali per bulan lokal. Transfer dan transaksi di sampah tidak dihitung. */
function groupByMonth(transactions: Transaction[]): Map<string, { income: number; expense: number }> {
  const map = new Map<string, { income: number; expense: number }>();
  for (const t of transactions) {
    if (t.deletedAt || t.type === "transfer") continue;
    const key = monthKeyLocal(t.date);
    const entry = map.get(key) ?? { income: 0, expense: 0 };
    if (t.type === "income") entry.income += t.amount;
    else entry.expense += t.amount;
    map.set(key, entry);
  }
  return map;
}

export function monthTotals(month: string, transactions: Transaction[]): MonthTotals {
  const e = groupByMonth(transactions).get(month) ?? { income: 0, expense: 0 };
  return { month, income: e.income, expense: e.expense, net: e.income - e.expense };
}

/** `count` bulan berakhir di `endMonth`, urut dari yang terlama ke terbaru. Bulan kosong = nol. */
export function buildTrend(endMonth: string, count: number, transactions: Transaction[]): MonthTotals[] {
  const grouped = groupByMonth(transactions);
  return Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(endMonth, i - (count - 1));
    const e = grouped.get(month) ?? { income: 0, expense: 0 };
    return { month, income: e.income, expense: e.expense, net: e.income - e.expense };
  });
}

export interface CategorySlice { categoryId: string; name: string; amount: number; /** 0..100, bagian dari total pengeluaran bulan itu */ percent: number }

export function expenseBreakdown(month: string, categories: Category[], transactions: Transaction[]): { slices: CategorySlice[]; total: number } {
  const byCat = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "expense" || t.deletedAt || monthKeyLocal(t.date) !== month) continue;
    const id = t.categoryId ?? "";
    byCat.set(id, (byCat.get(id) ?? 0) + t.amount);
  }
  const total = [...byCat.values()].reduce((s, v) => s + v, 0);
  const nameOf = (id: string) => (id === "" ? "Tanpa kategori" : categories.find(c => c.id === id)?.name ?? "(kategori tidak ditemukan)");
  const slices = [...byCat.entries()]
    .map(([id, amount]) => ({ categoryId: id, name: nameOf(id), amount, percent: total > 0 ? (amount / total) * 100 : 0 }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "id"));
  return { slices, total };
}

/** Bagian pemasukan yang tersisa (net/pemasukan), dalam persen. null kalau tidak ada pemasukan. Bisa negatif. */
export function savingsRate(income: number, net: number): number | null {
  return income > 0 ? Math.round((net / income) * 100) : null;
}

/** Perubahan persen dari `previous` ke `current`. null kalau pembanding nol. */
export function changePercent(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

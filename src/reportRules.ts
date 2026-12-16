import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";
import type { Category, Transaction } from "./db";
import { monthKeyLocal, periodRange } from "./dateUtils";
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

function categoryName(id: string, categories: Category[]): string {
  return id === "" ? "Tanpa kategori" : categories.find(c => c.id === id)?.name ?? "(kategori tidak ditemukan)";
}

export function breakdownByType(
  type: "income" | "expense",
  month: string,
  categories: Category[],
  transactions: Transaction[]
): { slices: CategorySlice[]; total: number } {
  const byCat = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== type || t.deletedAt || monthKeyLocal(t.date) !== month) continue;
    const id = t.categoryId ?? "";
    byCat.set(id, (byCat.get(id) ?? 0) + t.amount);
  }
  const total = [...byCat.values()].reduce((s, v) => s + v, 0);
  const nameOf = (id: string) => categoryName(id, categories);
  const slices = [...byCat.entries()]
    .map(([id, amount]) => ({ categoryId: id, name: nameOf(id), amount, percent: total > 0 ? (amount / total) * 100 : 0 }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "id"));
  return { slices, total };
}

export function expenseBreakdown(month: string, categories: Category[], transactions: Transaction[]): { slices: CategorySlice[]; total: number } {
  return breakdownByType("expense", month, categories, transactions);
}

export function incomeBreakdown(month: string, categories: Category[], transactions: Transaction[]): { slices: CategorySlice[]; total: number } {
  return breakdownByType("income", month, categories, transactions);
}

export interface CategoryTrendPoint { month: string; amount: number }

/** Tren nominal satu kategori selama `count` periode terakhir berakhir di `endMonth`. */
export function buildCategoryTrend(
  endMonth: string,
  count: number,
  categoryId: string,
  type: "income" | "expense",
  transactions: Transaction[]
): CategoryTrendPoint[] {
  const byMonth = new Map<string, number>();
  for (const t of transactions) {
    if (t.deletedAt || t.type !== type || (t.categoryId ?? "") !== categoryId) continue;
    const key = monthKeyLocal(t.date);
    byMonth.set(key, (byMonth.get(key) ?? 0) + t.amount);
  }
  return Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(endMonth, i - (count - 1));
    return { month, amount: byMonth.get(month) ?? 0 };
  });
}

/** Bagian pemasukan yang tersisa (net/pemasukan), dalam persen. null kalau tidak ada pemasukan. Bisa negatif. */
export function savingsRate(income: number, net: number): number | null {
  return income > 0 ? Math.round((net / income) * 100) : null;
}

/** Perubahan persen dari `previous` ke `current`. null kalau pembanding nol. */
export function changePercent(current: number, previous: number): number | null {
  return previous > 0 ? Math.round(((current - previous) / previous) * 100) : null;
}

// ---------- Laporan lanjutan ----------

export interface PeriodSpan {
  start: Date;
  /** Hari pertama SETELAH periode (batas atas eksklusif). */
  endExclusive: Date;
  totalDays: number;
  /** Hari yang sudah berjalan, termasuk hari ini. Periode lewat = totalDays, periode depan = 0. */
  elapsedDays: number;
  status: "past" | "current" | "future";
}

export function periodSpan(month: string, asOf: Date = new Date()): PeriodSpan {
  const { start, end } = periodRange(month);
  const s = startOfDay(start);
  const endExclusive = addDays(startOfDay(end), 1);
  const totalDays = differenceInCalendarDays(endExclusive, s);
  const today = startOfDay(asOf);
  if (today < s) return { start: s, endExclusive, totalDays, elapsedDays: 0, status: "future" };
  if (today >= endExclusive) return { start: s, endExclusive, totalDays, elapsedDays: totalDays, status: "past" };
  return { start: s, endExclusive, totalDays, elapsedDays: differenceInCalendarDays(today, s) + 1, status: "current" };
}

export interface CategoryChange extends CategorySlice {
  /** Pengeluaran kategori ini di periode pembanding. */
  previous: number;
  /** amount - previous (positif = naik). */
  delta: number;
  /** null kalau pembanding nol (kategori baru). */
  deltaPercent: number | null;
}
export interface CategoryComparison {
  slices: CategoryChange[];
  total: number;
  previousTotal: number;
  /** Periode berjalan dibandingkan dengan N hari pertama periode lalu (apel dengan apel). null = periode penuh vs periode penuh. */
  sameDays: number | null;
}

/**
 * Pengeluaran per kategori dibanding periode sebelumnya. Untuk periode yang masih berjalan, periode lalu hanya dihitung
 * sebanyak hari yang sudah berjalan, supaya tidak membandingkan periode setengah jadi dengan periode penuh.
 * Kategori yang ada di periode lalu tapi belum dipakai sekarang tetap muncul (jumlah 0) supaya penurunannya kelihatan.
 */
export function compareCategories(month: string, categories: Category[], transactions: Transaction[], asOf: Date = new Date()): CategoryComparison {
  const span = periodSpan(month, asOf);
  const sameDays = span.status === "current" ? span.elapsedDays : null;
  const prevKey = shiftMonth(month, -1);
  const prevStart = startOfDay(periodRange(prevKey).start);

  const prevByCat = new Map<string, number>();
  for (const t of transactions) {
    if (t.type !== "expense" || t.deletedAt || monthKeyLocal(t.date) !== prevKey) continue;
    if (sameDays !== null && differenceInCalendarDays(t.date, prevStart) >= sameDays) continue;
    const id = t.categoryId ?? "";
    prevByCat.set(id, (prevByCat.get(id) ?? 0) + t.amount);
  }
  const previousTotal = [...prevByCat.values()].reduce((s, v) => s + v, 0);

  const current = expenseBreakdown(month, categories, transactions);
  const slices: CategoryChange[] = current.slices.map(sl => {
    const previous = prevByCat.get(sl.categoryId) ?? 0;
    return { ...sl, previous, delta: sl.amount - previous, deltaPercent: changePercent(sl.amount, previous) };
  });
  const seen = new Set(current.slices.map(sl => sl.categoryId));
  for (const [id, previous] of prevByCat) {
    if (seen.has(id) || previous <= 0) continue;
    slices.push({ categoryId: id, name: categoryName(id, categories), amount: 0, percent: 0, previous, delta: -previous, deltaPercent: -100 });
  }
  slices.sort((a, b) => b.amount - a.amount || b.previous - a.previous || a.name.localeCompare(b.name, "id"));
  return { slices, total: current.total, previousTotal, sameDays };
}

export interface Pace {
  elapsedDays: number;
  totalDays: number;
  /** Hari tersisa termasuk hari ini. */
  daysLeft: number;
  avgPerDay: number;
  projectedExpense: number;
  /** null kalau belum ada pemasukan di periode ini. */
  projectedNet: number | null;
  /** Sisa pemasukan - pengeluaran sejauh ini. null kalau belum ada pemasukan. */
  netSoFar: number | null;
  /** Batas pengeluaran per hari supaya sisa tidak habis sebelum periode berakhir. 0 kalau sisa sudah nol/minus. null kalau belum ada pemasukan. */
  safePerDay: number | null;
}

/** Laju pengeluaran periode berjalan. null untuk periode yang sudah lewat atau belum mulai. */
export function periodPace(month: string, income: number, expense: number, asOf: Date = new Date()): Pace | null {
  const span = periodSpan(month, asOf);
  if (span.status !== "current") return null;
  const daysLeft = span.totalDays - span.elapsedDays + 1;
  const avgPerDay = Math.round(expense / span.elapsedDays);
  const projectedExpense = Math.round((expense / span.elapsedDays) * span.totalDays);
  const hasIncome = income > 0;
  const netSoFar = hasIncome ? income - expense : null;
  return {
    elapsedDays: span.elapsedDays,
    totalDays: span.totalDays,
    daysLeft,
    avgPerDay,
    projectedExpense,
    projectedNet: hasIncome ? income - projectedExpense : null,
    netSoFar,
    safePerDay: netSoFar === null ? null : netSoFar > 0 ? Math.floor(netSoFar / daysLeft) : 0
  };
}

/** Buang periode kosong di awal tren (sebelum ada data pertama). Periode terpilih (terakhir) selalu dipertahankan. */
export function trimLeadingEmpty(trend: MonthTotals[]): MonthTotals[] {
  const first = trend.findIndex(m => m.income > 0 || m.expense > 0);
  return first === -1 ? trend.slice(-1) : trend.slice(first);
}

export function transactionsOfCategory(type: "income" | "expense", month: string, categoryId: string, transactions: Transaction[]): Transaction[] {
  return transactions
    .filter(t => t.type === type && !t.deletedAt && monthKeyLocal(t.date) === month && (t.categoryId ?? "") === categoryId)
    .sort((a, b) => b.date.getTime() - a.date.getTime() || b.amount - a.amount);
}

/** Transaksi pengeluaran satu kategori di satu periode, terbaru dulu. categoryId "" = tanpa kategori. */
export function expensesOfCategory(month: string, categoryId: string, transactions: Transaction[]): Transaction[] {
  return transactionsOfCategory("expense", month, categoryId, transactions);
}

/** Transaksi pemasukan satu kategori di satu periode, terbaru dulu. */
export function incomesOfCategory(month: string, categoryId: string, transactions: Transaction[]): Transaction[] {
  return transactionsOfCategory("income", month, categoryId, transactions);
}

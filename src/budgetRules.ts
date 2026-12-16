import type { BudgetItem, Category, Transaction } from "./db";
import { monthKeyLocal, getPeriodStartDay, periodRange } from "./dateUtils";

export type BudgetStatus = "ok" | "warn" | "over";

export const BUDGET_STATUS_LABEL: Record<BudgetStatus, string> = { ok: "Aman", warn: "Hampir habis", over: "Melebihi" };

/** Batas "hampir habis": pemakaian >= 80% dari anggaran. */
export const BUDGET_WARN_PERCENT = 80;

export interface BudgetRow {
  itemId: string;
  categoryId: string;
  categoryName: string;
  /** Batas efektif bulan ini (termasuk rollover bila diaktifkan) */
  limit: number;
  /** Batas dasar yang diatur untuk bulan ini */
  baseLimit: number;
  /** Sisa/defisit yang dibawa dari bulan sebelumnya (0 jika rollover nonaktif) */
  rollover: number;
  actual: number;
  /** limit - actual; negatif = melebihi anggaran */
  remaining: number;
  /** pemakaian dalam persen, dibulatkan (bisa > 100) */
  percent: number;
  status: BudgetStatus;
}

export interface UnbudgetedRow { categoryId: string; categoryName: string; actual: number }

export interface BudgetSummary {
  rows: BudgetRow[];
  totalLimit: number;
  /** Pengeluaran pada kategori yang punya anggaran */
  totalActual: number;
  totalRemaining: number;
  /** Pengeluaran pada kategori yang TIDAK punya anggaran bulan ini */
  unbudgeted: UnbudgetedRow[];
  unbudgetedTotal: number;
}

/**
 * Baris anggaran yang perlu perhatian (hampir habis atau melebihi), untuk panel Dashboard.
 * `summary.rows` sudah urut dari pemakaian tertinggi, jadi yang melebihi otomatis di atas.
 */
export function budgetAlerts(summary: BudgetSummary): BudgetRow[] {
  return summary.rows.filter(r => r.status !== "ok");
}

/** Pakai aritmetika integer (bukan pembagian desimal) supaya batas 80%/100% tepat. */
export function budgetStatus(actual: number, limit: number): BudgetStatus {
  if (limit <= 0) return actual > 0 ? "over" : "ok";
  if (actual > limit) return "over";
  if (actual * 100 >= limit * BUDGET_WARN_PERCENT) return "warn";
  return "ok";
}

/**
 * Ringkasan anggaran satu bulan. Realisasi = total transaksi EXPENSE aktif (bukan di sampah)
 * pada bulan itu (zona waktu lokal). Pemasukan dan transfer tidak dihitung.
 * Jika `rollover` aktif, sisa/lebih dari kategori yang sama di bulan sebelumnya ditambahkan ke batas bulan ini.
 */
export function summarizeBudget(month: string, items: BudgetItem[], categories: Category[], transactions: Transaction[], rollover = false): BudgetSummary {
  const spentByCategory = new Map<string, number>();
  const prevMonth = rollover ? shiftMonth(month, -1) : "";
  const prevSpentByCategory = new Map<string, number>();

  for (const t of transactions) {
    if (t.type !== "expense" || t.deletedAt || !t.categoryId) continue;
    const key = monthKeyLocal(t.date);
    if (key === month) {
      spentByCategory.set(t.categoryId, (spentByCategory.get(t.categoryId) ?? 0) + t.amount);
    } else if (rollover && key === prevMonth) {
      prevSpentByCategory.set(t.categoryId, (prevSpentByCategory.get(t.categoryId) ?? 0) + t.amount);
    }
  }

  const prevLimitByCategory = rollover
    ? new Map(items.filter(i => i.month === prevMonth).map(i => [i.categoryId, i.limit]))
    : new Map<string, number>();

  const nameOf = (id: string) => categories.find(c => c.id === id)?.name ?? "(kategori tidak ditemukan)";
  const monthItems = items.filter(i => i.month === month);

  const rows: BudgetRow[] = monthItems.map(i => {
    const actual = spentByCategory.get(i.categoryId) ?? 0;
    const prevLimit = prevLimitByCategory.get(i.categoryId);
    const rolloverDelta = rollover && prevLimit !== undefined
      ? prevLimit - (prevSpentByCategory.get(i.categoryId) ?? 0)
      : 0;
    const limit = Math.max(0, i.limit + rolloverDelta);
    const percent = limit > 0 ? Math.round((actual / limit) * 100) : actual > 0 ? 100 : 0;
    return {
      itemId: i.id,
      categoryId: i.categoryId,
      categoryName: nameOf(i.categoryId),
      limit,
      baseLimit: i.limit,
      rollover: rolloverDelta,
      actual,
      remaining: limit - actual,
      percent,
      status: budgetStatus(actual, limit)
    };
  });
  // Yang paling mendesak (pemakaian tertinggi) di atas.
  rows.sort((a, b) => {
    const ra = a.limit > 0 ? a.actual / a.limit : a.actual > 0 ? Number.POSITIVE_INFINITY : 0;
    const rb = b.limit > 0 ? b.actual / b.limit : b.actual > 0 ? Number.POSITIVE_INFINITY : 0;
    return rb - ra || a.categoryName.localeCompare(b.categoryName, "id");
  });

  const budgeted = new Set(monthItems.map(i => i.categoryId));
  const unbudgeted: UnbudgetedRow[] = [...spentByCategory.entries()]
    .filter(([id]) => !budgeted.has(id))
    .map(([id, actual]) => ({ categoryId: id, categoryName: nameOf(id), actual }))
    .sort((a, b) => b.actual - a.actual);

  const totalLimit = rows.reduce((s, r) => s + r.limit, 0);
  const totalActual = rows.reduce((s, r) => s + r.actual, 0);
  return {
    rows,
    totalLimit,
    totalActual,
    totalRemaining: totalLimit - totalActual,
    unbudgeted,
    unbudgetedTotal: unbudgeted.reduce((s, r) => s + r.actual, 0)
  };
}

export const isMonthKey = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** "2026-01" digeser -1 => "2025-12" */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

const dayMonth = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });
const dayMonthYear = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });

/** Bulan kalender biasa: "Desember 2026". Periode custom: "25 Nov – 24 Des 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const sd = getPeriodStartDay();
  if (sd <= 1) return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1));
  const { start, end } = periodRange(month, sd);
  return start.getFullYear() === end.getFullYear()
    ? `${dayMonth.format(start)} – ${dayMonthYear.format(end)}`
    : `${dayMonthYear.format(start)} – ${dayMonthYear.format(end)}`;
}

export function monthLabelShort(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const sd = getPeriodStartDay();
  if (sd <= 1) return new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric" }).format(new Date(y, m - 1, 1));
  const { start, end } = periodRange(month, sd);
  return `${dayMonth.format(start)} – ${dayMonth.format(end)}`;
}

export type LimitResult = { ok: true; value: number } | { ok: false; error: string };

export function parseLimit(input: string): LimitResult {
  const raw = input.trim();
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value <= 0) {
    return { ok: false, error: "Batas anggaran harus bilangan bulat rupiah lebih dari 0." };
  }
  return { ok: true, value };
}

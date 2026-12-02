import type { BudgetItem, Category, RecurringRule, Transaction } from "./db";

export type CategoryType = Category["type"];
export const CATEGORY_TYPES: CategoryType[] = ["expense", "income"];
export const CATEGORY_TYPE_LABEL: Record<CategoryType, string> = { expense: "Pengeluaran", income: "Pemasukan" };
export const MAX_CATEGORY_NAME = 40;

export interface CategoryFormValues { name: string; type: string }
export interface ParsedCategory { name: string; type: CategoryType }
export type CategoryParseResult = { ok: true; value: ParsedCategory } | { ok: false; error: string };

const fail = (error: string): CategoryParseResult => ({ ok: false, error });

/**
 * Validasi form kategori. `existing` = semua kategori (termasuk yang diarsipkan).
 * Nama harus unik per jenis (tanpa peduli huruf besar/kecil) supaya dropdown tidak berisi dua "Makan" yang sama.
 */
export function parseCategoryInput(v: CategoryFormValues, existing: Category[], editingId?: string): CategoryParseResult {
  const name = v.name.trim().replace(/\s+/g, " ");
  if (!name) return fail("Nama kategori wajib diisi.");
  if (name.length > MAX_CATEGORY_NAME) return fail(`Nama kategori maksimal ${MAX_CATEGORY_NAME} karakter.`);
  if (!CATEGORY_TYPES.includes(v.type as CategoryType)) return fail("Jenis kategori tidak valid.");

  const clash = existing.find(c => c.id !== editingId && c.type === v.type && c.name.toLowerCase() === name.toLowerCase());
  if (clash) {
    return fail(clash.isActive
      ? `Sudah ada kategori ${CATEGORY_TYPE_LABEL[clash.type].toLowerCase()} bernama "${clash.name}".`
      : `Kategori "${clash.name}" sudah ada tapi sedang diarsipkan. Aktifkan kembali dari halaman Kategori.`);
  }
  return { ok: true, value: { name, type: v.type as CategoryType } };
}

/** Kategori bawaan (inc-0, exp-3, ...) tetap di urutan seed; kategori buatan sendiri menyusul, urut abjad. */
const SEEDED = /^(?:inc|exp)-(\d+)$/;
export function sortCategories(list: Category[]): Category[] {
  return [...list].sort((a, b) => {
    const ma = SEEDED.exec(a.id), mb = SEEDED.exec(b.id);
    if (ma && mb) return Number(ma[1]) - Number(mb[1]) || a.id.localeCompare(b.id);
    if (ma) return -1;
    if (mb) return 1;
    return a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id);
  });
}

/**
 * Kategori yang boleh dipilih untuk transaksi/anggaran/tagihan baru: hanya yang aktif.
 * `keepId` = kategori yang sudah terpasang di data yang sedang diedit; tetap ditampilkan walau sudah diarsipkan
 * supaya form edit tidak kehilangan pilihannya.
 */
export function selectableCategories(categories: Category[], type: CategoryType, keepId?: string): Category[] {
  return categories.filter(c => c.type === type && (c.isActive || c.id === keepId));
}

export interface CategoryUsage { transactions: number; budgets: number; rules: number; total: number }

const EMPTY_USAGE: CategoryUsage = { transactions: 0, budgets: 0, rules: 0, total: 0 };

/** Pemakaian per kategori. Transaksi di sampah ikut dihitung: kalau dipulihkan, kategorinya harus masih ada. */
export function categoryUsage(transactions: Transaction[], budgetItems: BudgetItem[], rules: RecurringRule[]): Map<string, CategoryUsage> {
  const map = new Map<string, CategoryUsage>();
  const bump = (id: string | undefined, key: "transactions" | "budgets" | "rules") => {
    if (!id) return;
    const u = map.get(id) ?? { ...EMPTY_USAGE };
    u[key] += 1;
    u.total += 1;
    map.set(id, u);
  };
  for (const t of transactions) bump(t.categoryId, "transactions");
  for (const b of budgetItems) bump(b.categoryId, "budgets");
  for (const r of rules) bump(r.categoryId, "rules");
  return map;
}

export const usageOf = (map: Map<string, CategoryUsage>, id: string): CategoryUsage => map.get(id) ?? EMPTY_USAGE;

export function describeUsage(u: CategoryUsage): string {
  if (u.total === 0) return "Belum dipakai";
  const parts: string[] = [];
  if (u.transactions) parts.push(`${u.transactions} transaksi`);
  if (u.budgets) parts.push(`${u.budgets} anggaran`);
  if (u.rules) parts.push(`${u.rules} tagihan`);
  return parts.join(" · ");
}

function isLastActive(cat: Category, all: Category[]): boolean {
  return cat.isActive && all.filter(c => c.type === cat.type && c.isActive).length <= 1;
}

/** Form transaksi butuh minimal satu kategori aktif per jenis, jadi yang terakhir tidak boleh diarsipkan. */
export function archiveBlocker(cat: Category, all: Category[]): string | null {
  if (isLastActive(cat, all)) return `Minimal harus ada satu kategori ${CATEGORY_TYPE_LABEL[cat.type].toLowerCase()} yang aktif.`;
  return null;
}

/** Hapus permanen hanya untuk kategori yang belum pernah dipakai. Selebihnya arsipkan supaya riwayat tetap utuh. */
export function deleteBlocker(cat: Category, all: Category[], usage: CategoryUsage): string | null {
  if (usage.total > 0) return `Kategori ini dipakai (${describeUsage(usage)}). Arsipkan saja supaya riwayatnya tetap utuh.`;
  return archiveBlocker(cat, all);
}

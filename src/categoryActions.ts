import { db, type Category } from "./db";
import type { ParsedCategory } from "./categoryRules";

/** Tambah (tanpa editingId) atau ganti nama (dengan editingId). Jenis tidak bisa diubah karena transaksi lama terikat padanya. */
export async function saveCategory(parsed: ParsedCategory, editingId?: string): Promise<string> {
  if (!editingId) {
    const id = crypto.randomUUID();
    await db.categories.add({ id, name: parsed.name, type: parsed.type, isActive: true });
    return id;
  }
  const existing = await db.categories.get(editingId);
  if (!existing) throw new Error("Kategori ini sudah tidak ada.");
  await db.categories.put({ ...existing, name: parsed.name });
  return editingId;
}

export async function setCategoryActive(id: string, isActive: boolean): Promise<void> {
  await db.categories.update(id, { isActive });
}

/** Hapus permanen. Dicek ulang di dalam transaksi database supaya tidak ada transaksi/anggaran/tagihan yang jadi yatim. */
export async function deleteCategory(id: string): Promise<Category> {
  return db.transaction("rw", [db.categories, db.transactions, db.budgetItems, db.recurringRules], async () => {
    const cat = await db.categories.get(id);
    if (!cat) throw new Error("Kategori ini sudah tidak ada.");
    const [tx, budgets, rules] = await Promise.all([
      db.transactions.where("categoryId").equals(id).count(),
      db.budgetItems.filter(b => b.categoryId === id).count(),
      db.recurringRules.filter(r => r.categoryId === id).count()
    ]);
    if (tx + budgets + rules > 0) throw new Error("Kategori ini sudah dipakai, jadi tidak bisa dihapus. Arsipkan saja.");
    await db.categories.delete(id);
    return cat;
  });
}

export async function restoreCategory(cat: Category): Promise<void> {
  if (await db.categories.get(cat.id)) return;
  await db.categories.add(cat);
}

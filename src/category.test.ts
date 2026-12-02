import { describe, expect, it } from "vitest";
import type { BudgetItem, Category, RecurringRule, Transaction } from "./db";
import { archiveBlocker, categoryUsage, deleteBlocker, describeUsage, parseCategoryInput, selectableCategories, sortCategories, usageOf } from "./categoryRules";
import { parseTransactionInput } from "./transactionRules";
import { parseRuleInput } from "./recurringRules";

const cat = (id: string, name: string, type: Category["type"], isActive = true): Category => ({ id, name, type, isActive });
const CATS = [cat("exp-0", "Makan", "expense"), cat("exp-1", "Transport", "expense"), cat("inc-0", "Gaji", "income")];

describe("parseCategoryInput", () => {
  it("merapikan spasi dan menerima nama valid", () => {
    expect(parseCategoryInput({ name: "  Pulsa   &  Internet ", type: "expense" }, CATS)).toEqual({ ok: true, value: { name: "Pulsa & Internet", type: "expense" } });
  });
  it("menolak kosong, kepanjangan, dan jenis ngawur", () => {
    expect(parseCategoryInput({ name: "   ", type: "expense" }, CATS).ok).toBe(false);
    expect(parseCategoryInput({ name: "x".repeat(41), type: "expense" }, CATS).ok).toBe(false);
    expect(parseCategoryInput({ name: "Ok", type: "transfer" }, CATS).ok).toBe(false);
  });
  it("menolak nama ganda per jenis tanpa peduli huruf besar/kecil, tapi boleh sama di jenis lain", () => {
    expect(parseCategoryInput({ name: "makan", type: "expense" }, CATS).ok).toBe(false);
    expect(parseCategoryInput({ name: "Makan", type: "income" }, CATS).ok).toBe(true);
  });
  it("ganti nama ke nama sendiri boleh; ke nama kategori lain tidak", () => {
    expect(parseCategoryInput({ name: "MAKAN", type: "expense" }, CATS, "exp-0").ok).toBe(true);
    expect(parseCategoryInput({ name: "Transport", type: "expense" }, CATS, "exp-0").ok).toBe(false);
  });
  it("kalau bentrok dengan kategori arsip, pesan menyuruh mengaktifkan kembali", () => {
    const r = parseCategoryInput({ name: "Lama", type: "expense" }, [...CATS, cat("x", "Lama", "expense", false)]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/diarsipkan/);
  });
});

describe("sortCategories & selectableCategories", () => {
  it("kategori bawaan tetap di urutan seed, kategori baru menyusul urut abjad", () => {
    const list = [cat("zzz", "Zakat", "expense"), cat("exp-10", "K10", "expense"), cat("aaa", "Arisan", "expense"), cat("exp-2", "K2", "expense")];
    expect(sortCategories(list).map(c => c.id)).toEqual(["exp-2", "exp-10", "aaa", "zzz"]);
  });
  it("hanya yang aktif muncul, kecuali kategori yang sedang dipakai data yang diedit", () => {
    const all = [...CATS, cat("old", "Lama", "expense", false)];
    expect(selectableCategories(all, "expense").map(c => c.id)).toEqual(["exp-0", "exp-1"]);
    expect(selectableCategories(all, "expense", "old").map(c => c.id)).toEqual(["exp-0", "exp-1", "old"]);
  });
});

describe("pemakaian & pemblokiran", () => {
  const now = new Date();
  const tx = (id: string, categoryId?: string, deletedAt?: Date): Transaction => ({ id, date: now, type: "expense", amount: 1, accountId: "a", categoryId, description: "", createdAt: now, updatedAt: now, deletedAt });
  const budget: BudgetItem = { id: "b", month: "2026-12", categoryId: "exp-0", limit: 10 };
  const rule = { id: "r", categoryId: "exp-1" } as RecurringRule;

  it("menghitung transaksi (termasuk yang di sampah), anggaran, dan tagihan", () => {
    const u = categoryUsage([tx("1", "exp-0"), tx("2", "exp-0", now), tx("3")], [budget], [rule]);
    expect(usageOf(u, "exp-0")).toEqual({ transactions: 2, budgets: 1, rules: 0, total: 3 });
    expect(usageOf(u, "exp-1").rules).toBe(1);
    expect(usageOf(u, "tidak-ada").total).toBe(0);
    expect(describeUsage(usageOf(u, "exp-0"))).toBe("2 transaksi · 1 anggaran");
    expect(describeUsage(usageOf(u, "nol"))).toBe("Belum dipakai");
  });
  it("kategori yang sudah dipakai tidak boleh dihapus, yang belum boleh", () => {
    const used = { transactions: 1, budgets: 0, rules: 0, total: 1 };
    expect(deleteBlocker(CATS[0], CATS, used)).toMatch(/Arsipkan/);
    expect(deleteBlocker(CATS[0], CATS, usageOf(new Map(), "x"))).toBeNull();
  });
  it("kategori aktif terakhir per jenis tidak boleh diarsipkan/dihapus", () => {
    expect(archiveBlocker(CATS[2], CATS)).toMatch(/pemasukan/);
    expect(deleteBlocker(CATS[2], CATS, usageOf(new Map(), "x"))).toMatch(/pemasukan/);
    expect(archiveBlocker(CATS[0], CATS)).toBeNull();
  });
});

describe("kategori arsip di validasi transaksi & tagihan", () => {
  const accounts = [{ id: "a", name: "Tunai", type: "cash" as const, initialBalance: 0, isActive: true, createdAt: new Date() }];
  const cats = [...CATS, cat("old", "Lama", "expense", false)];
  const form = { type: "expense" as const, date: "2026-12-03", amount: "1000", accountId: "a", toAccountId: "", categoryId: "old", description: "" };

  it("transaksi baru tidak boleh pakai kategori arsip, tapi edit transaksi lama boleh mempertahankannya", () => {
    expect(parseTransactionInput(form, accounts, cats).ok).toBe(false);
    expect(parseTransactionInput(form, accounts, cats, "old").ok).toBe(true);
  });
  it("tagihan sama", () => {
    const rf = { name: "Listrik", amount: "1000", categoryId: "old", accountId: "a", frequency: "monthly", dueDate: "2026-12-10" };
    expect(parseRuleInput(rf, accounts, cats).ok).toBe(false);
    expect(parseRuleInput(rf, accounts, cats, "old").ok).toBe(true);
  });
});

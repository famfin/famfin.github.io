import { describe, expect, it } from "vitest";
import type { Account, Category, Transaction } from "./db";
import { EMPTY_FILTER, dateRangeError, filterTransactions, isFilterActive, summarizeTransactions, type TxFilter } from "./transactionFilter";

const acc = (id: string, name: string): Account => ({ id, name, type: "bank", initialBalance: 0, isActive: true, createdAt: new Date(2026, 0, 1) });
const cat = (id: string, name: string, type: "income" | "expense"): Category => ({ id, name, type, isActive: true });
const accounts = [acc("a1", "BCA Gaji"), acc("a2", "Dompet Tunai")];
const categories = [cat("c-food", "Makan Siang", "expense"), cat("c-fuel", "Bensin", "expense"), cat("c-pay", "Gaji", "income")];

let n = 0;
const tx = (o: Partial<Transaction> & Pick<Transaction, "type" | "amount">): Transaction => ({
  id: `t${++n}`, date: new Date(2026, 10, 15, 12), accountId: "a1", description: "", createdAt: new Date(), updatedAt: new Date(), ...o
});
const f = (patch: Partial<TxFilter>): TxFilter => ({ ...EMPTY_FILTER, ...patch });
const ids = (rows: Transaction[]) => rows.map(r => r.id).sort();

describe("filterTransactions", () => {
  const nasi = tx({ type: "expense", amount: 25000, categoryId: "c-food", description: "Nasi Padang" });
  const bensin = tx({ type: "expense", amount: 75000, categoryId: "c-fuel", description: "isi pertalite", accountId: "a2" });
  const gaji = tx({ type: "income", amount: 5000000, categoryId: "c-pay", description: "", date: new Date(2026, 10, 25, 9) });
  const pindah = tx({ type: "transfer", amount: 100000, accountId: "a1", toAccountId: "a2", description: "tarik tunai", date: new Date(2026, 9, 31, 23, 59) });
  const all = [nasi, bensin, gaji, pindah];
  const run = (patch: Partial<TxFilter>) => filterTransactions(all, f(patch), accounts, categories);

  it("filter kosong mengembalikan semua", () => {
    expect(run({})).toHaveLength(4);
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
  });

  it("cari teks: keterangan, nama kategori, nama rekening asal & tujuan; tidak peka huruf besar", () => {
    expect(ids(run({ query: "NASI" }))).toEqual([nasi.id]);
    expect(ids(run({ query: "bensin" }))).toEqual([bensin.id]); // dari nama kategori
    expect(ids(run({ query: "dompet" }))).toEqual([bensin.id, pindah.id].sort()); // rekening asal / tujuan
    expect(ids(run({ query: "  nasi  " }))).toEqual([nasi.id]); // spasi pinggir diabaikan
    expect(run({ query: "tidak ada" })).toEqual([]);
  });

  it("cari angka: boleh pakai Rp dan titik ribuan", () => {
    expect(ids(run({ query: "75000" }))).toEqual([bensin.id]);
    expect(ids(run({ query: "75.000" }))).toEqual([bensin.id]);
    expect(ids(run({ query: "Rp 75.000" }))).toEqual([bensin.id]);
    expect(ids(run({ query: "rp75.000" }))).toEqual([bensin.id]);
  });

  it("filter jenis, rekening (asal ATAU tujuan), kategori", () => {
    expect(ids(run({ type: "expense" }))).toEqual([nasi.id, bensin.id].sort());
    expect(ids(run({ type: "transfer" }))).toEqual([pindah.id]);
    expect(ids(run({ accountId: "a2" }))).toEqual([bensin.id, pindah.id].sort());
    expect(ids(run({ categoryId: "c-pay" }))).toEqual([gaji.id]);
  });

  it("rentang tanggal inklusif di kedua ujung (pakai tanggal lokal, termasuk jam 23:59)", () => {
    expect(ids(run({ from: "2026-10-31", to: "2026-10-31" }))).toEqual([pindah.id]);
    expect(ids(run({ from: "2026-11-01" }))).toEqual([nasi.id, bensin.id, gaji.id].sort());
    expect(ids(run({ to: "2026-11-15" }))).toEqual([nasi.id, bensin.id, pindah.id].sort());
    expect(ids(run({ from: "2026-11-15", to: "2026-11-25" }))).toEqual([nasi.id, bensin.id, gaji.id].sort());
  });

  it("rentang terbalik: hasil kosong dan ada pesan error", () => {
    const bad = f({ from: "2026-11-20", to: "2026-11-01" });
    expect(dateRangeError(bad)).toMatch(/lebih awal/);
    expect(filterTransactions(all, bad, accounts, categories)).toEqual([]);
    expect(dateRangeError(f({ from: "2026-11-01", to: "2026-11-01" }))).toBeNull();
  });

  it("kriteria digabung (AND)", () => {
    expect(ids(run({ type: "expense", accountId: "a2", query: "pertalite" }))).toEqual([bensin.id]);
    expect(run({ type: "income", accountId: "a2" })).toEqual([]);
  });

  it("tidak mengubah array asal", () => {
    const copy = [...all];
    run({ type: "income" });
    expect(all).toEqual(copy);
  });

  it("isFilterActive: spasi saja tidak dihitung aktif; kriteria apa pun dihitung", () => {
    expect(isFilterActive(f({ query: "   " }))).toBe(false);
    for (const p of [{ query: "x" }, { type: "income" as const }, { accountId: "a1" }, { categoryId: "c" }, { from: "2026-01-01" }, { to: "2026-01-01" }]) {
      expect(isFilterActive(f(p)), JSON.stringify(p)).toBe(true);
    }
  });
});

describe("summarizeTransactions", () => {
  it("menjumlah masuk & keluar; transfer tidak dihitung", () => {
    const rows = [tx({ type: "income", amount: 100 }), tx({ type: "expense", amount: 30 }), tx({ type: "expense", amount: 20 }), tx({ type: "transfer", amount: 999, toAccountId: "a2" })];
    expect(summarizeTransactions(rows)).toEqual({ count: 4, income: 100, expense: 50 });
    expect(summarizeTransactions([])).toEqual({ count: 0, income: 0, expense: 0 });
  });
});

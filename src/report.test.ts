import { describe, expect, it } from "vitest";
import type { Category, Transaction } from "./db";
import { monthTotals, buildTrend, expenseBreakdown, savingsRate, changePercent } from "./reportRules";

const cats: Category[] = [
  { id: "exp-1", name: "Makan", type: "expense", isActive: true },
  { id: "exp-2", name: "Transportasi", type: "expense", isActive: true },
  { id: "inc-0", name: "Gaji", type: "income", isActive: true }
];
const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, date: new Date(2026, 10, 15, 12), type: "expense", amount: 1000, accountId: "a", categoryId: "exp-1",
  description: id, createdAt: new Date(), updatedAt: new Date(), ...over
});

describe("monthTotals / buildTrend", () => {
  const txs = [
    tx("in", { type: "income", categoryId: "inc-0", amount: 5_000_000 }),
    tx("e1", { amount: 800_000 }),
    tx("e2", { categoryId: "exp-2", amount: 200_000 }),
    tx("transfer", { type: "transfer", categoryId: undefined, toAccountId: "b", amount: 9_999_999 }),
    tx("sampah", { amount: 9_999_999, deletedAt: new Date() }),
    tx("okt", { amount: 123, date: new Date(2026, 9, 31, 23, 59) }),
    tx("des", { amount: 456, date: new Date(2026, 11, 1, 0, 0) })
  ];

  it("hanya income/expense aktif; transfer dan sampah diabaikan; batas bulan lokal", () => {
    expect(monthTotals("2026-11", txs)).toEqual({ month: "2026-11", income: 5_000_000, expense: 1_000_000, net: 4_000_000 });
    expect(monthTotals("2026-10", txs)).toMatchObject({ income: 0, expense: 123, net: -123 });
    expect(monthTotals("2026-12", txs)).toMatchObject({ expense: 456 });
    expect(monthTotals("2026-09", txs)).toEqual({ month: "2026-09", income: 0, expense: 0, net: 0 });
  });

  it("buildTrend: n bulan berakhir di bulan terpilih, urut lama -> baru, lintas tahun, bulan kosong = nol", () => {
    const t = buildTrend("2027-02", 6, txs);
    expect(t.map(m => m.month)).toEqual(["2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(t[1].expense).toBe(123);
    expect(t[2]).toMatchObject({ income: 5_000_000, expense: 1_000_000 });
    expect(t[5]).toEqual({ month: "2027-02", income: 0, expense: 0, net: 0 });
    expect(buildTrend("2026-11", 1, txs)).toHaveLength(1);
  });
});

describe("expenseBreakdown", () => {
  it("urut terbesar, persen dari total, nama kategori; hanya expense aktif bulan itu", () => {
    const b = expenseBreakdown("2026-11", cats, [
      tx("a", { amount: 600 }), tx("b", { categoryId: "exp-2", amount: 300 }), tx("c", { categoryId: "exp-2", amount: 100 }),
      tx("income", { type: "income", categoryId: "inc-0", amount: 5000 }),
      tx("sampah", { amount: 5000, deletedAt: new Date() }),
      tx("bulan-lain", { amount: 5000, date: new Date(2026, 9, 15) })
    ]);
    expect(b.total).toBe(1000);
    expect(b.slices.map(s => [s.name, s.amount, s.percent])).toEqual([["Makan", 600, 60], ["Transportasi", 400, 40]]);
  });
  it("kategori tak dikenal / kosong diberi nama cadangan; bulan tanpa pengeluaran -> kosong", () => {
    const b = expenseBreakdown("2026-11", cats, [tx("x", { categoryId: "hantu", amount: 10 }), tx("y", { categoryId: undefined, amount: 5 })]);
    expect(b.slices.map(s => s.name).sort()).toEqual(["(kategori tidak ditemukan)", "Tanpa kategori"]);
    expect(expenseBreakdown("2026-01", cats, []).slices).toEqual([]);
    expect(expenseBreakdown("2026-01", cats, []).total).toBe(0);
  });
});

describe("savingsRate / changePercent", () => {
  it("savingsRate: null tanpa pemasukan; bisa negatif; dibulatkan", () => {
    expect(savingsRate(0, -500)).toBeNull();
    expect(savingsRate(4_000_000, 3_500_000)).toBe(88); // 87,5 -> 88
    expect(savingsRate(100_000, -200_000)).toBe(-200);
    expect(savingsRate(1000, 0)).toBe(0);
  });
  it("changePercent: null kalau pembanding nol; naik, turun, sama", () => {
    expect(changePercent(500, 0)).toBeNull();
    expect(changePercent(500, 400)).toBe(25);
    expect(changePercent(300, 400)).toBe(-25);
    expect(changePercent(400, 400)).toBe(0);
  });
});

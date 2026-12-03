import { afterEach, describe, expect, it } from "vitest";
import { getPeriodStartDay, monthKeyLocal, periodKeyLocal, periodRange, setPeriodStartDay } from "./dateUtils";
import { monthLabel, monthLabelShort, summarizeBudget } from "./budgetRules";
import { buildTrend, expenseBreakdown, monthTotals } from "./reportRules";
import type { BudgetItem, Category, Transaction } from "./db";

const d = (y: number, m: number, day: number, h = 12) => new Date(y, m - 1, day, h, 0, 0);
const tx = (id: string, date: Date, type: Transaction["type"], amount: number, categoryId?: string): Transaction => ({
  id, date, type, amount, accountId: "a1", categoryId, description: "", createdAt: date, updatedAt: date
});

afterEach(() => { setPeriodStartDay(1); localStorage.clear(); });

describe("tanggal mulai periode", () => {
  it("default tanggal 1 = bulan kalender (perilaku lama tidak berubah)", () => {
    expect(getPeriodStartDay()).toBe(1);
    expect(monthKeyLocal(d(2026, 12, 1))).toBe("2026-12");
    expect(monthKeyLocal(d(2026, 12, 31, 23))).toBe("2026-12");
  });

  it("tanggal 25: sebelum 25 masuk bulan itu, mulai 25 masuk bulan berikutnya", () => {
    expect(periodKeyLocal(d(2026, 11, 24, 23), 25)).toBe("2026-11");
    expect(periodKeyLocal(d(2026, 11, 25, 0), 25)).toBe("2026-12");
    expect(periodKeyLocal(d(2026, 12, 3), 25)).toBe("2026-12");
    expect(periodKeyLocal(d(2026, 12, 24, 23), 25)).toBe("2026-12");
  });

  it("melewati pergantian tahun: 25 Des masuk periode Januari tahun berikutnya", () => {
    expect(periodKeyLocal(d(2026, 12, 25), 25)).toBe("2027-01");
    expect(periodKeyLocal(d(2026, 12, 31), 25)).toBe("2027-01");
    expect(periodKeyLocal(d(2027, 1, 24), 25)).toBe("2027-01");
    expect(periodKeyLocal(d(2027, 1, 25), 25)).toBe("2027-02");
  });

  it("Februari (tanggal mulai 28 selalu ada)", () => {
    expect(periodKeyLocal(d(2027, 2, 27), 28)).toBe("2027-02");
    expect(periodKeyLocal(d(2027, 2, 28), 28)).toBe("2027-03");
  });

  it("setPeriodStartDay menyimpan, mempengaruhi monthKeyLocal, dan menolak angka tidak valid", () => {
    expect(setPeriodStartDay(25)).toBe(true);
    expect(localStorage.getItem("famfin_period_start_day")).toBe("25");
    expect(monthKeyLocal(d(2026, 11, 25))).toBe("2026-12");
    for (const bad of [0, 29, -1, 1.5, NaN]) expect(setPeriodStartDay(bad)).toBe(false);
    expect(getPeriodStartDay()).toBe(25);
  });

  it("periodRange: awal & akhir periode", () => {
    const r = periodRange("2026-12", 25);
    expect(r.start).toEqual(new Date(2026, 10, 25));
    expect(r.end).toEqual(new Date(2026, 11, 24));
    const j = periodRange("2027-01", 25);
    expect(j.start).toEqual(new Date(2026, 11, 25));
    expect(j.end).toEqual(new Date(2027, 0, 24));
    const std = periodRange("2026-02", 1);
    expect(std.start).toEqual(new Date(2026, 1, 1));
    expect(std.end).toEqual(new Date(2026, 1, 28));
  });
});

describe("label periode", () => {
  it("tanggal 1: label bulan biasa", () => {
    expect(monthLabel("2026-12")).toMatch(/Desember 2026/);
  });
  it("tanggal 25: label rentang tanggal", () => {
    setPeriodStartDay(25);
    expect(monthLabel("2026-12")).toMatch(/^25 Nov.* – 24 Des.* 2026$/);
    expect(monthLabel("2027-01")).toMatch(/^25 Des.* 2026 – 24 Jan.* 2027$/);
    expect(monthLabelShort("2026-12")).toMatch(/^25 Nov.* – 24 Des/);
  });
});

describe("laporan & anggaran ikut periode", () => {
  const cats: Category[] = [{ id: "c1", name: "Makan", type: "expense", isActive: true }];
  const txs = [
    tx("1", d(2026, 11, 20), "expense", 100, "c1"),   // periode Nov (25 Okt – 24 Nov)
    tx("2", d(2026, 11, 25), "income", 5000),          // gaji -> periode Des
    tx("3", d(2026, 12, 2), "expense", 300, "c1"),     // periode Des
    tx("4", d(2026, 12, 25), "income", 5000),          // gaji berikutnya -> periode Jan
    tx("5", d(2026, 12, 26), "expense", 70, "c1")      // periode Jan
  ];

  it("tanggal 1: hitungan bulan kalender seperti sebelumnya", () => {
    // Desember kalender: gaji 25 Des + belanja 2 Des (300) + belanja 26 Des (70)
    expect(monthTotals("2026-12", txs)).toMatchObject({ income: 5000, expense: 370 });
  });

  it("tanggal 25: gaji tgl 25 masuk periode yang dibiayainya", () => {
    setPeriodStartDay(25);
    expect(monthTotals("2026-11", txs)).toMatchObject({ income: 0, expense: 100 });
    expect(monthTotals("2026-12", txs)).toMatchObject({ income: 5000, expense: 300, net: 4700 });
    expect(monthTotals("2027-01", txs)).toMatchObject({ income: 5000, expense: 70 });
  });

  it("tren & breakdown & anggaran memakai periode yang sama", () => {
    setPeriodStartDay(25);
    expect(buildTrend("2027-01", 3, txs).map(m => m.expense)).toEqual([100, 300, 70]);
    expect(expenseBreakdown("2026-12", cats, txs).total).toBe(300);
    const items: BudgetItem[] = [{ id: "b", month: "2026-12", categoryId: "c1", limit: 400 }];
    expect(summarizeBudget("2026-12", items, cats, txs).totalActual).toBe(300);
  });
});

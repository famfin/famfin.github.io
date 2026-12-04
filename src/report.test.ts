import { describe, expect, it } from "vitest";
import type { Category, Transaction } from "./db";
import { afterEach } from "vitest";
import { monthTotals, buildTrend, expenseBreakdown, savingsRate, changePercent, periodSpan, compareCategories, periodPace, trimLeadingEmpty, expensesOfCategory } from "./reportRules";
import { setPeriodStartDay } from "./dateUtils";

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

const D = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe("periodSpan", () => {
  afterEach(() => { setPeriodStartDay(1); localStorage.clear(); });
  it("berjalan / lewat / belum mulai, hitung hari termasuk hari ini", () => {
    expect(periodSpan("2026-11", D(2026, 11, 10))).toMatchObject({ status: "current", elapsedDays: 10, totalDays: 30 });
    expect(periodSpan("2026-11", D(2026, 11, 30, 23))).toMatchObject({ status: "current", elapsedDays: 30 });
    expect(periodSpan("2026-11", D(2026, 12, 1, 0))).toMatchObject({ status: "past", elapsedDays: 30 });
    expect(periodSpan("2026-11", D(2026, 10, 31))).toMatchObject({ status: "future", elapsedDays: 0 });
  });
  it("periode mulai tgl 25: 25 Nov - 24 Des = periode Desember", () => {
    setPeriodStartDay(25);
    expect(periodSpan("2026-12", D(2026, 11, 25, 0))).toMatchObject({ status: "current", elapsedDays: 1, totalDays: 30 });
    expect(periodSpan("2026-12", D(2026, 12, 3))).toMatchObject({ status: "current", elapsedDays: 9 });
    expect(periodSpan("2026-12", D(2026, 12, 25, 0))).toMatchObject({ status: "past" });
    expect(periodSpan("2026-12", D(2026, 11, 24, 23))).toMatchObject({ status: "future" });
  });
});

describe("compareCategories", () => {
  const txs = [
    tx("o1", { amount: 100, date: D(2026, 10, 5) }),                          // Makan, 5 Okt (hari ke-5)
    tx("o2", { amount: 900, date: D(2026, 10, 12) }),                         // Makan, hari ke-12: di luar 10 hari pertama
    tx("o3", { amount: 50, categoryId: "exp-2", date: D(2026, 10, 3) }),      // Transportasi
    tx("n1", { amount: 300, date: D(2026, 11, 2) }),                          // Makan
    tx("n2", { amount: 70, categoryId: "exp-3", date: D(2026, 11, 8) }),      // Hiburan (baru)
    tx("sampah", { amount: 9999, deletedAt: new Date(), date: D(2026, 10, 4) })
  ];
  const catsPlus = [...cats, { id: "exp-3", name: "Hiburan", type: "expense" as const, isActive: true }];

  it("periode berjalan: pembanding hanya N hari pertama periode lalu; kategori baru dan kategori yang hilang ikut tampil", () => {
    const c = compareCategories("2026-11", catsPlus, txs, D(2026, 11, 10));
    expect(c.sameDays).toBe(10);
    expect(c.total).toBe(370);
    expect(c.previousTotal).toBe(150);
    expect(c.slices.map(s => [s.name, s.amount, s.previous, s.delta, s.deltaPercent])).toEqual([
      ["Makan", 300, 100, 200, 200],
      ["Hiburan", 70, 0, 70, null],
      ["Transportasi", 0, 50, -50, -100]
    ]);
  });

  it("periode lewat: periode penuh vs periode penuh", () => {
    const c = compareCategories("2026-11", catsPlus, txs, D(2026, 12, 15));
    expect(c.sameDays).toBeNull();
    expect(c.previousTotal).toBe(1050);
    expect(c.slices.find(s => s.name === "Makan")).toMatchObject({ previous: 1000, delta: -700, deltaPercent: -70 });
  });

  it("tanpa pembanding sama sekali: previousTotal 0 dan semua deltaPercent null", () => {
    const c = compareCategories("2026-11", catsPlus, [txs[3]], D(2026, 12, 15));
    expect(c.previousTotal).toBe(0);
    expect(c.slices.every(s => s.deltaPercent === null)).toBe(true);
  });
});

describe("periodPace", () => {
  it("rata-rata, proyeksi, sisa, dan batas aman per hari", () => {
    const p = periodPace("2026-11", 3000, 600, D(2026, 11, 10))!;
    expect(p).toMatchObject({ elapsedDays: 10, totalDays: 30, daysLeft: 21, avgPerDay: 60, projectedExpense: 1800, projectedNet: 1200, netSoFar: 2400, safePerDay: 114 });
  });
  it("tanpa pemasukan: tidak ada proyeksi sisa / batas harian; pengeluaran melebihi pemasukan: batas aman 0", () => {
    expect(periodPace("2026-11", 0, 600, D(2026, 11, 10))).toMatchObject({ projectedNet: null, netSoFar: null, safePerDay: null, projectedExpense: 1800 });
    expect(periodPace("2026-11", 500, 600, D(2026, 11, 10))).toMatchObject({ netSoFar: -100, safePerDay: 0 });
  });
  it("hari terakhir: sisa 1 hari; periode lewat / belum mulai: null", () => {
    expect(periodPace("2026-11", 3000, 2900, D(2026, 11, 30))).toMatchObject({ daysLeft: 1, safePerDay: 100 });
    expect(periodPace("2026-11", 3000, 600, D(2026, 12, 1))).toBeNull();
    expect(periodPace("2026-11", 3000, 600, D(2026, 10, 31))).toBeNull();
  });
});

describe("trimLeadingEmpty / expensesOfCategory", () => {
  const m = (month: string, income: number, expense: number) => ({ month, income, expense, net: income - expense });
  it("membuang periode kosong di awal saja; semua kosong -> sisakan yang terakhir", () => {
    expect(trimLeadingEmpty([m("a", 0, 0), m("b", 0, 5), m("c", 0, 0), m("d", 1, 1)]).map(x => x.month)).toEqual(["b", "c", "d"]);
    expect(trimLeadingEmpty([m("a", 0, 0), m("b", 0, 0)]).map(x => x.month)).toEqual(["b"]);
  });
  it("hanya pengeluaran aktif kategori & periode itu, terbaru dulu; \"\" = tanpa kategori", () => {
    const list = expensesOfCategory("2026-11", "exp-1", [
      tx("a", { date: D(2026, 11, 3) }), tx("b", { date: D(2026, 11, 9) }), tx("lain", { categoryId: "exp-2" }),
      tx("sampah", { deletedAt: new Date() }), tx("bulan-lain", { date: D(2026, 10, 9) }), tx("masuk", { type: "income" })
    ]);
    expect(list.map(x => x.id)).toEqual(["b", "a"]);
    expect(expensesOfCategory("2026-11", "", [tx("x", { categoryId: undefined })]).map(x => x.id)).toEqual(["x"]);
  });
});

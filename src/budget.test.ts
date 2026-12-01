import { beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { db, type BudgetItem, type Category, type Transaction } from "./db";
import { budgetStatus, summarizeBudget, shiftMonth, monthLabel, parseLimit, isMonthKey } from "./budgetRules";
import { parseBackup } from "./backupSchema";
import { exportBackup, importBackup } from "./backup";

const cats: Category[] = [
  { id: "exp-0", name: "Dapur", type: "expense", isActive: true },
  { id: "exp-1", name: "Makan", type: "expense", isActive: true },
  { id: "exp-2", name: "Transportasi", type: "expense", isActive: true },
  { id: "inc-0", name: "Gaji", type: "income", isActive: true }
];
const item = (id: string, categoryId: string, limit: number, month = "2026-11"): BudgetItem => ({ id, month, categoryId, limit });
const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, date: new Date(2026, 10, 15, 12), type: "expense", amount: 1000, accountId: "a", categoryId: "exp-1",
  description: id, createdAt: new Date(), updatedAt: new Date(), ...over
});

describe("budgetStatus (batas tepat, aritmetika integer)", () => {
  it("ok < 80%, warn 80%..100% (termasuk tepat 100%), over > 100%", () => {
    expect(budgetStatus(0, 1000)).toBe("ok");
    expect(budgetStatus(799, 1000)).toBe("ok");
    expect(budgetStatus(800, 1000)).toBe("warn");
    expect(budgetStatus(1000, 1000)).toBe("warn");
    expect(budgetStatus(1001, 1000)).toBe("over");
    expect(budgetStatus(7, 10)).toBe("ok");
    expect(budgetStatus(8, 10)).toBe("warn");
  });
});

describe("summarizeBudget", () => {
  it("menghitung hanya expense aktif di bulan itu pada kategori beranggaran", () => {
    const s = summarizeBudget("2026-11", [item("b1", "exp-1", 100_000)], cats, [
      tx("ok1", { amount: 30_000 }),
      tx("ok2", { amount: 20_000 }),
      tx("income", { type: "income", amount: 999_999 }),                 // jenis bukan expense (kategori sama)
      tx("transfer", { type: "transfer", categoryId: undefined, toAccountId: "b", amount: 999_999 }),
      tx("deleted", { amount: 999_999, deletedAt: new Date() }),         // di sampah
      tx("bulan-lain", { amount: 999_999, date: new Date(2026, 9, 15, 12) }),
      tx("kategori-lain", { categoryId: "exp-2", amount: 5_000 })
    ]);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({ categoryName: "Makan", limit: 100_000, actual: 50_000, remaining: 50_000, percent: 50, status: "ok" });
    expect(s.totalLimit).toBe(100_000);
    expect(s.totalActual).toBe(50_000);
    expect(s.totalRemaining).toBe(50_000);
    expect(s.unbudgeted).toEqual([{ categoryId: "exp-2", categoryName: "Transportasi", actual: 5_000 }]);
    expect(s.unbudgetedTotal).toBe(5_000);
  });

  it("batas bulan memakai waktu lokal: 30 Nov 23:59 masuk Nov, 1 Des 00:00 masuk Des, 31 Okt 23:59 masuk Okt", () => {
    const txs = [
      tx("nov-akhir", { date: new Date(2026, 10, 30, 23, 59), amount: 1 }),
      tx("des-awal", { date: new Date(2026, 11, 1, 0, 0), amount: 10 }),
      tx("okt-akhir", { date: new Date(2026, 9, 31, 23, 59), amount: 100 })
    ];
    const at = (m: string) => summarizeBudget(m, [item("b", "exp-1", 1000, m)], cats, txs).totalActual;
    expect(at("2026-11")).toBe(1);
    expect(at("2026-12")).toBe(10);
    expect(at("2026-10")).toBe(100);
  });

  it("anggaran bulan lain diabaikan; kategori tak dikenal diberi nama cadangan", () => {
    const s = summarizeBudget("2026-11", [item("lain", "exp-1", 500, "2026-10"), item("hantu", "xxx", 700)], cats, []);
    expect(s.rows.map(r => r.itemId)).toEqual(["hantu"]);
    expect(s.rows[0].categoryName).toMatch(/tidak ditemukan/);
  });

  it("urut: pemakaian tertinggi (rasio) di atas; status & persen per baris; total hanya kategori beranggaran", () => {
    const s = summarizeBudget("2026-11", [item("a", "exp-0", 100_000), item("b", "exp-1", 100_000), item("c", "exp-2", 100_000)], cats, [
      tx("t1", { categoryId: "exp-0", amount: 10_000 }),
      tx("t2", { categoryId: "exp-1", amount: 120_000 }),
      tx("t3", { categoryId: "exp-2", amount: 85_000 })
    ]);
    expect(s.rows.map(r => [r.categoryName, r.percent, r.status])).toEqual([["Makan", 120, "over"], ["Transportasi", 85, "warn"], ["Dapur", 10, "ok"]]);
    expect(s.rows[0].remaining).toBe(-20_000);
    expect(s.totalActual).toBe(215_000);
    expect(s.totalRemaining).toBe(85_000);
  });
});

describe("shiftMonth / monthLabel / parseLimit / isMonthKey", () => {
  it("shiftMonth melewati batas tahun", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-11", 13)).toBe("2027-12");
    expect(shiftMonth("2026-11", -12)).toBe("2025-11");
    expect(shiftMonth("2026-03", 0)).toBe("2026-03");
  });
  it("monthLabel", () => { expect(monthLabel("2026-11")).toBe("November 2026"); });
  it("parseLimit menolak nol, negatif, desimal, kosong, notasi ilmiah, terlalu besar", () => {
    expect(parseLimit(" 1500000 ")).toEqual({ ok: true, value: 1_500_000 });
    for (const bad of ["0", "-5", "1.5", "", "1e3", "abc", "9".repeat(20)]) expect(parseLimit(bad).ok, bad).toBe(false);
  });
  it("isMonthKey", () => {
    expect(isMonthKey("2026-11")).toBe(true);
    for (const bad of ["2026-13", "2026-00", "2026-1", "26-11", "2026/11", ""]) expect(isMonthKey(bad), bad).toBe(false);
  });
});

describe("database v2 (anggaran)", () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it("upgrade dari v1: data lama utuh, tabel anggaran baru bisa dipakai", async () => {
    await db.delete();
    const legacy = new Dexie("family_finance_db");
    legacy.version(1).stores({
      accounts: "id, name, type, isActive",
      categories: "id, name, type, isActive",
      transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]"
    });
    await legacy.open();
    await legacy.table("accounts").add({ id: "a", name: "Lama", type: "bank", initialBalance: 123, isActive: true, createdAt: new Date() });
    await legacy.table("categories").bulkAdd(cats);
    await legacy.table("transactions").add(tx("lama", { deletedAt: new Date() }));
    legacy.close();

    await db.open(); // aplikasi membuka dengan skema v2 -> upgrade
    expect(await db.accounts.count()).toBe(1);
    expect((await db.accounts.get("a"))!.initialBalance).toBe(123);
    expect(await db.transactions.count()).toBe(1);
    expect((await db.transactions.get("lama"))!.deletedAt).toBeInstanceOf(Date);
    expect(await db.budgetItems.count()).toBe(0);
    await db.budgetItems.add(item("b", "exp-1", 1000));
    expect(await db.budgetItems.count()).toBe(1);
  });

  it("indeks unik [bulan+kategori] menolak anggaran ganda, tapi bulan/kategori lain boleh", async () => {
    await db.budgetItems.add(item("1", "exp-1", 1000));
    await expect(db.budgetItems.add(item("2", "exp-1", 2000))).rejects.toThrow();
    await db.budgetItems.add(item("3", "exp-1", 2000, "2026-12"));
    await db.budgetItems.add(item("4", "exp-2", 2000));
    expect(await db.budgetItems.count()).toBe(3);
  });
});

describe("backup & anggaran", () => {
  const iso = new Date(2026, 10, 20).toISOString();
  const doc = (budgetItems?: unknown) => JSON.stringify({
    app: "Family Finance", version: 1,
    data: {
      accounts: [{ id: "a", name: "A", type: "bank", initialBalance: 0, isActive: true, createdAt: iso }],
      categories: cats,
      transactions: [],
      ...(budgetItems === undefined ? {} : { budgetItems })
    }
  });
  const bi = (over: object = {}) => ({ id: "b1", month: "2026-11", categoryId: "exp-1", limit: 1000, ...over });

  it("backup lama (tanpa budgetItems) tetap valid -> daftar kosong", () => {
    expect(parseBackup(doc()).budgetItems).toEqual([]);
  });
  it("menerima anggaran valid", () => {
    expect(parseBackup(doc([bi(), bi({ id: "b2", categoryId: "exp-2" }), bi({ id: "b3", month: "2026-12" })])).budgetItems).toHaveLength(3);
  });
  it("menolak anggaran rusak", () => {
    const bad: [string, unknown][] = [
      ["limit nol", [bi({ limit: 0 })]],
      ["limit desimal", [bi({ limit: 10.5 })]],
      ["bulan salah format", [bi({ month: "2026-13" })]],
      ["kategori tidak ada", [bi({ categoryId: "hantu" })]],
      ["kategori income", [bi({ categoryId: "inc-0" })]],
      ["ID ganda", [bi(), bi({ categoryId: "exp-2" })]],
      ["bulan+kategori ganda", [bi(), bi({ id: "b2" })]]
    ];
    for (const [name, v] of bad) expect(() => parseBackup(doc(v)), name).toThrow();
  });

  it("export memuat budgetItems; restore mengganti anggaran lama; restore backup lama mengosongkannya", async () => {
    await db.delete(); await db.open();
    await db.accounts.add({ id: "a", name: "A", type: "bank", initialBalance: 0, isActive: true, createdAt: new Date() });
    await db.categories.bulkAdd(cats);
    await db.budgetItems.add(item("keep", "exp-1", 5000));

    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await exportBackup();
    const exported = JSON.parse(await captured!.text());
    expect(exported.data.budgetItems).toEqual([{ id: "keep", month: "2026-11", categoryId: "exp-1", limit: 5000 }]);

    await db.budgetItems.clear();
    await importBackup(new File([JSON.stringify(exported)], "b.json"));
    expect((await db.budgetItems.toArray()).map(b => b.id)).toEqual(["keep"]);

    await importBackup(new File([doc()], "lama.json")); // format sebelum fitur anggaran
    expect(await db.budgetItems.count()).toBe(0);

    // file rusak tidak menghapus anggaran yang ada
    await db.budgetItems.add(item("aman", "exp-1", 1));
    await expect(importBackup(new File([doc([bi({ limit: 0 })])], "rusak.json"))).rejects.toThrow();
    expect(await db.budgetItems.count()).toBe(1);
    vi.restoreAllMocks();
  });
});

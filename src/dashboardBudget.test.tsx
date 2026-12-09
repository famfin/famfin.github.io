import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type BudgetItem, type Category, type Transaction } from "./db";
import { monthKeyLocal, setPeriodStartDay } from "./dateUtils";
import { budgetAlerts, monthLabel, shiftMonth, summarizeBudget } from "./budgetRules";

const NOW = new Date();
const THIS = monthKeyLocal(NOW);
const PREV = shiftMonth(THIS, -1);
const prevDate = (() => { const [y, m] = PREV.split("-").map(Number); return new Date(y, m - 1, 15, 12); })();

// ---- unit: budgetAlerts ----
const cats: Category[] = ["A", "B", "C", "D"].map((name, i) => ({ id: `exp-${i}`, name, type: "expense", isActive: true }));
const bi = (id: string, categoryId: string, limit: number, month = "2026-11"): BudgetItem => ({ id, month, categoryId, limit });
const sp = (id: string, categoryId: string, amount: number): Transaction => ({
  id, date: new Date(2026, 10, 15, 12), type: "expense", amount, accountId: "a", categoryId, description: id, createdAt: new Date(), updatedAt: new Date()
});

describe("budgetAlerts", () => {
  it("hanya yang hampir habis (>=80%, termasuk tepat 100%) dan melebihi; urut paling mendesak dulu", () => {
    const summary = summarizeBudget("2026-11",
      [bi("1", "exp-0", 1000), bi("2", "exp-1", 1000), bi("3", "exp-2", 1000), bi("4", "exp-3", 1000)], cats,
      [sp("a", "exp-0", 799), sp("b", "exp-1", 800), sp("c", "exp-2", 1500), sp("d", "exp-3", 1000)]);
    const alerts = budgetAlerts(summary);
    expect(alerts.map(r => [r.categoryName, r.status])).toEqual([["C", "over"], ["D", "warn"], ["B", "warn"]]);
  });
  it("kosong kalau semua aman atau tidak ada anggaran", () => {
    expect(budgetAlerts(summarizeBudget("2026-11", [bi("1", "exp-0", 1000)], cats, [sp("a", "exp-0", 100)]))).toEqual([]);
    expect(budgetAlerts(summarizeBudget("2026-11", [], cats, [sp("a", "exp-0", 100)]))).toEqual([]);
  });
});

// ---- UI: panel di Dashboard ----
async function renderApp() {
  render(<App />);
  await screen.findByText("Rekening Bank");
}
const panel = () => screen.queryByRole("region", { name: "Anggaran perlu perhatian" });
const spend = (id: string, categoryId: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({
  id, date: NOW, type: "expense", amount, accountId: "cash", categoryId, description: id, createdAt: NOW, updatedAt: NOW, ...over
});

let names: string[] = [];
beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  names = (await db.categories.toArray()).filter(c => c.type === "expense").sort((a, b) => a.id.localeCompare(b.id)).map(c => c.name);
});
afterEach(() => { vi.restoreAllMocks(); setPeriodStartDay(1); });

describe("Dashboard: peringatan anggaran", () => {
  it("menampilkan yang melebihi dan hampir habis (urut mendesak dulu), tidak menampilkan yang aman", async () => {
    await db.budgetItems.bulkAdd([
      { id: "b0", month: THIS, categoryId: "exp-0", limit: 100_000 },
      { id: "b1", month: THIS, categoryId: "exp-1", limit: 100_000 },
      { id: "b2", month: THIS, categoryId: "exp-2", limit: 100_000 }
    ]);
    await db.transactions.bulkAdd([spend("t0", "exp-0", 50_000), spend("t1", "exp-1", 90_000), spend("t2", "exp-2", 130_000)]);
    await renderApp();

    const p = within(panel()!);
    const rows = p.getAllByText(/dari Rp/).map(el => el.closest(".account-row")!);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain(names[2]);
    expect(rows[0].textContent).toMatch(/lebih Rp\s*30\.000/);
    expect(rows[0].textContent).toContain("Melebihi");
    expect(rows[1].textContent).toContain(names[1]);
    expect(rows[1].textContent).toMatch(/sisa Rp\s*10\.000/);
    expect(rows[1].textContent).toContain("Hampir habis");
    expect(panel()!.textContent).not.toContain(names[0]);
    expect(p.getByText(/2 kategori hampir habis atau melebihi batas bulan ini/)).toBeTruthy();
  });

  it("tidak ada panel kalau semua aman, belum ada anggaran, atau yang melebihi ada di bulan lain / di sampah", async () => {
    await db.budgetItems.bulkAdd([
      { id: "ok", month: THIS, categoryId: "exp-0", limit: 100_000 },
      { id: "old", month: PREV, categoryId: "exp-1", limit: 100_000 }
    ]);
    await db.transactions.bulkAdd([
      spend("ok1", "exp-0", 10_000),
      spend("lama", "exp-1", 500_000, { date: prevDate }),            // melebihi, tapi bulan lalu
      spend("sampah", "exp-0", 500_000, { deletedAt: NOW })           // melebihi, tapi di sampah
    ]);
    await renderApp();
    expect(panel()).toBeNull();
  });

  it("tanpa anggaran sama sekali: tidak ada panel", async () => {
    await renderApp();
    expect(panel()).toBeNull();
  });

  it("maksimal 5 baris, sisanya diringkas", async () => {
    const ids = ["exp-0", "exp-1", "exp-2", "exp-3", "exp-4", "exp-5", "exp-6"];
    const have = (await db.categories.toArray()).map(c => c.id);
    const use = ids.filter(i => have.includes(i));
    expect(use.length).toBeGreaterThanOrEqual(6);
    await db.budgetItems.bulkAdd(use.map((c, i) => ({ id: `b${i}`, month: THIS, categoryId: c, limit: 10_000 })));
    await db.transactions.bulkAdd(use.map((c, i) => spend(`t${i}`, c, 20_000)));
    await renderApp();
    expect(within(panel()!).getAllByText(/dari Rp/)).toHaveLength(5);
    expect(within(panel()!).getByText(`+${use.length - 5} lagi di halaman Anggaran`)).toBeTruthy();
  });

  it("'Lihat anggaran' membuka periode berjalan, walau halaman Anggaran terakhir dibuka di bulan lain", async () => {
    const user = userEvent.setup();
    await db.budgetItems.add({ id: "b", month: THIS, categoryId: "exp-0", limit: 10_000 });
    await db.transactions.add(spend("t", "exp-0", 20_000));
    await renderApp();

    // Pindah ke Anggaran, mundur satu bulan, balik ke Dashboard
    await user.click(screen.getByRole("button", { name: "Anggaran" }));
    await user.click(await screen.findByRole("button", { name: "Bulan sebelumnya" }));
    expect(screen.getByText(monthLabel(PREV))).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Dashboard" }));

    await user.click(within(panel()!).getByRole("button", { name: "Lihat anggaran" }));
    await screen.findByText("Anggaran bulanan");
    expect(screen.getByText(monthLabel(THIS))).toBeTruthy();
  });

  it("memakai kata 'periode ini' kalau tanggal mulai periode bukan 1", async () => {
    setPeriodStartDay(25);
    const key = monthKeyLocal(NOW); // periode berjalan menurut pengaturan baru
    await db.budgetItems.add({ id: "b", month: key, categoryId: "exp-0", limit: 10_000 });
    await db.transactions.add(spend("t", "exp-0", 20_000));
    await renderApp();
    expect(within(panel()!).getByText(/batas periode ini/)).toBeTruthy();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearMonthlyCache, db, getCachedMonthlyTotals, queryTransactionsByDateRange, queryTransactionsPage,
  seedDatabase, type BudgetItem, type Category, type Transaction
} from "./db";
import { exportBackup, mergeBackup, restoreSnapshot } from "./backup";
import { summarizeBudget } from "./budgetRules";
import { buildCategoryTrend, incomeBreakdown, incomesOfCategory } from "./reportRules";
import { buildReminderDigest, resetReminderSessionForTest } from "./reminders";
import { saveDebt, addPayment } from "./debtActions";
import { hasBiometricUnlock, isBiometricSupported, registerBiometricUnlock, removeBiometricUnlock, verifyBiometricUnlock } from "./pinLock";

const NOW = new Date(2026, 10, 15, 12, 0, 0);

beforeEach(async () => {
  await db.delete();
  await db.open();
  await seedDatabase();
  resetReminderSessionForTest();
});

describe("mergeBackup (sinkronisasi keluarga tanpa menimpa)", () => {
  it("menambah data baru, memperbarui transaksi yang lebih baru, menjaga aturan unik anggaran/tabungan/hutang, dan bisa di-Urungkan", async () => {
    const older = new Date(2026, 10, 10, 12);
    const newer = new Date(2026, 10, 12, 12);
    await db.transactions.add({
      id: "tx-shared", date: NOW, type: "expense", amount: 10_000, accountId: "cash",
      categoryId: "exp-1", description: "Versi lama", createdAt: older, updatedAt: older
    });
    await db.transactions.add({
      id: "tx-partner", date: NOW, type: "expense", amount: 25_000, accountId: "bank",
      categoryId: "exp-2", description: "Dari HP pasangan", createdAt: newer, updatedAt: newer
    });
    await db.budgetItems.add({ id: "b-partner", month: "2026-11", categoryId: "exp-1", limit: 500_000 });
    await db.debts.add({ id: "d-partner", direction: "owe", person: "Adi", principal: 100_000, startDate: "2026-11-01", note: "", createdAt: NOW });

    // Buat file backup dari kondisi "pasangan"
    let blobRef: Blob | undefined;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = (b: Blob | MediaSource) => {
      blobRef = b as Blob;
      return "blob:t";
    };
    URL.revokeObjectURL = () => {};
    HTMLAnchorElement.prototype.click = () => {};
    await exportBackup();
    const capturedText = await blobRef!.text();
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
    HTMLAnchorElement.prototype.click = origClick;

    // Ubah DB lokal menjadi kondisi perangkat utama
    await db.transactions.clear();
    await db.budgetItems.clear();
    await db.debts.clear();
    await db.transactions.add({
      id: "tx-local", date: NOW, type: "income", amount: 1_000_000, accountId: "bank",
      categoryId: "inc-0", description: "Gaji lokal", createdAt: NOW, updatedAt: NOW
    });
    await db.transactions.add({
      id: "tx-shared", date: NOW, type: "expense", amount: 99_000, accountId: "cash",
      categoryId: "exp-1", description: "Versi lebih baru di lokal", createdAt: older, updatedAt: newer
    });
    // Anggaran bulan & kategori sama sudah ada di lokal -> tidak boleh bikin ConstraintError
    await db.budgetItems.add({ id: "b-local", month: "2026-11", categoryId: "exp-1", limit: 300_000 });

    const file = new File([capturedText], "partner.json", { type: "application/json" });
    const stats = await mergeBackup(file);

    expect(stats.addedTransactions).toBe(1); // tx-partner
    expect(stats.updatedTransactions).toBe(0); // lokal lebih baru
    expect(stats.addedBudgets).toBe(0); // exp-1 di 2026-11 sudah ada
    expect(stats.addedDebts).toBe(1); // d-partner

    expect(await db.transactions.get("tx-local")).toBeDefined();
    expect(await db.transactions.get("tx-partner")).toBeDefined();
    expect((await db.transactions.get("tx-shared"))!.amount).toBe(99_000);
    expect((await db.budgetItems.get("b-local"))!.limit).toBe(300_000);

    // Urungkan lewat snapshot
    await restoreSnapshot();
    expect(await db.transactions.get("tx-partner")).toBeUndefined();
    expect(await db.transactions.get("tx-local")).toBeDefined();
  });
});

describe("rollover anggaran", () => {
  const cats: Category[] = [{ id: "exp-1", name: "Makan", type: "expense", isActive: true }];
  const items: BudgetItem[] = [
    { id: "b1", month: "2026-10", categoryId: "exp-1", limit: 500_000 },
    { id: "b2", month: "2026-11", categoryId: "exp-1", limit: 500_000 }
  ];
  const txs: Transaction[] = [
    { id: "t1", date: new Date(2026, 9, 10, 12), type: "expense", amount: 350_000, accountId: "cash", categoryId: "exp-1", description: "Okt", createdAt: NOW, updatedAt: NOW },
    { id: "t2", date: new Date(2026, 10, 5, 12), type: "expense", amount: 200_000, accountId: "cash", categoryId: "exp-1", description: "Nov", createdAt: NOW, updatedAt: NOW }
  ];

  it("tanpa rollover memakai batas dasar; dengan rollover membawa sisa bulan lalu", () => {
    const off = summarizeBudget("2026-11", items, cats, txs, false);
    expect(off.rows[0].limit).toBe(500_000);
    expect(off.rows[0].rollover).toBe(0);
    expect(off.rows[0].remaining).toBe(300_000);

    const on = summarizeBudget("2026-11", items, cats, txs, true);
    expect(on.rows[0].baseLimit).toBe(500_000);
    expect(on.rows[0].rollover).toBe(150_000);
    expect(on.rows[0].limit).toBe(650_000);
    expect(on.rows[0].remaining).toBe(450_000);
  });
});

describe("laporan pemasukan & tren per kategori", () => {
  const cats: Category[] = [
    { id: "inc-0", name: "Gaji", type: "income", isActive: true },
    { id: "inc-1", name: "Bonus", type: "income", isActive: true },
    { id: "exp-1", name: "Makan", type: "expense", isActive: true }
  ];
  const txs: Transaction[] = [
    { id: "i1", date: new Date(2026, 10, 1, 12), type: "income", amount: 4_000_000, accountId: "bank", categoryId: "inc-0", description: "Gaji Nov", createdAt: NOW, updatedAt: NOW },
    { id: "i2", date: new Date(2026, 10, 5, 12), type: "income", amount: 1_000_000, accountId: "bank", categoryId: "inc-1", description: "Bonus Nov", createdAt: NOW, updatedAt: NOW },
    { id: "i3", date: new Date(2026, 9, 1, 12), type: "income", amount: 3_500_000, accountId: "bank", categoryId: "inc-0", description: "Gaji Okt", createdAt: NOW, updatedAt: NOW }
  ];

  it("incomeBreakdown & incomesOfCategory menghitung porsi dan daftar pemasukan", () => {
    const inc = incomeBreakdown("2026-11", cats, txs);
    expect(inc.total).toBe(5_000_000);
    expect(inc.slices.map(s => [s.name, s.percent])).toEqual([["Gaji", 80], ["Bonus", 20]]);
    expect(incomesOfCategory("2026-11", "inc-0", txs).map(x => x.id)).toEqual(["i1"]);
  });

  it("buildCategoryTrend menghasilkan tren 6 periode untuk kategori tertentu", () => {
    const tr = buildCategoryTrend("2026-11", 3, "inc-0", "income", txs);
    expect(tr).toEqual([
      { month: "2026-09", amount: 3_500_000 },
      { month: "2026-10", amount: 3_500_000 },
      { month: "2026-11", amount: 4_000_000 }
    ]);
  });
});

describe("debtActions dengan opsi transaksi rekening tertaut", () => {
  it("saveDebt dan addPayment dengan linkedTx mencatat transaksi atomik di rekening", async () => {
    const debt = await saveDebt(
      { direction: "owe", person: "Budi", principal: 500_000, startDate: "2026-11-01", note: "" },
      undefined,
      { type: "income", date: new Date(2026, 10, 1, 12), amount: 500_000, accountId: "bank", categoryId: "inc-3", description: "Hutang ke Budi" }
    );
    expect(await db.transactions.count()).toBe(1);

    await addPayment(
      debt.id,
      { amount: 200_000, date: "2026-11-10", note: "Cicil 1" },
      { type: "expense", date: new Date(2026, 10, 10, 12), amount: 200_000, accountId: "bank", categoryId: "exp-8", description: "Bayar Hutang ke Budi" }
    );
    expect(await db.transactions.count()).toBe(2);
  });
});

describe("reminders.buildReminderDigest", () => {
  it("mengembalikan ringkasan saat ada tagihan/hutang hari ini atau backup basi", () => {
    const digest = buildReminderDigest(
      [{ id: "r1", name: "Listrik", amount: 100_000, categoryId: "exp-4", accountId: "bank", frequency: "monthly", anchorDate: "2026-11-15", nextDueDate: "2026-11-15", isActive: true }],
      [{ id: "d1", direction: "owe", person: "Ani", principal: 100_000, startDate: "2026-11-01", dueDate: "2026-11-10", note: "", createdAt: NOW }],
      [],
      { level: "stale", days: 10 },
      "2026-11-15"
    );
    expect(digest).not.toBeNull();
    expect(digest!.urgentBills).toBe(1);
    expect(digest!.urgentDebts).toBe(1);
    expect(digest!.backupNeedsAttention).toBe(true);
    expect(digest!.body).toMatch(/1 tagihan/);
    expect(digest!.body).toMatch(/1 hutang/);
  });
});

describe("kueri terindeks & cache agregasi db.ts", () => {
  it("queryTransactionsByDateRange dan queryTransactionsPage mengambil data sesuai indeks tanggal", async () => {
    await db.transactions.bulkAdd([
      { id: "q1", date: new Date(2026, 9, 10, 12), type: "expense", amount: 10_000, accountId: "cash", categoryId: "exp-1", description: "Okt", createdAt: NOW, updatedAt: NOW },
      { id: "q2", date: new Date(2026, 10, 12, 12), type: "expense", amount: 20_000, accountId: "cash", categoryId: "exp-1", description: "Nov 1", createdAt: NOW, updatedAt: NOW },
      { id: "q3", date: new Date(2026, 10, 20, 12), type: "income", amount: 30_000, accountId: "bank", categoryId: "inc-0", description: "Nov 2", createdAt: NOW, updatedAt: NOW },
      { id: "q4", date: new Date(2026, 10, 21, 12), type: "expense", amount: 40_000, accountId: "cash", categoryId: "exp-1", description: "Sampah", createdAt: NOW, updatedAt: NOW, deletedAt: NOW }
    ]);

    const nov = await queryTransactionsByDateRange(new Date(2026, 10, 1, 0), new Date(2026, 10, 30, 23, 59));
    expect(nov.map(t => t.id)).toEqual(["q3", "q2"]);

    const page1 = await queryTransactionsPage(2, 0);
    expect(page1.map(t => t.id)).toEqual(["q3", "q2"]);
    const page2 = await queryTransactionsPage(2, 2);
    expect(page2.map(t => t.id)).toEqual(["q1"]);
  });

  it("getCachedMonthlyTotals menyimpan hasil per signature dan mereset saat signature berubah", () => {
    clearMonthlyCache();
    let calls = 0;
    const fn = () => { calls++; return { income: 100, expense: 50 }; };
    expect(getCachedMonthlyTotals("1:1", "2026-11", fn)).toEqual({ income: 100, expense: 50 });
    expect(getCachedMonthlyTotals("1:1", "2026-11", fn)).toEqual({ income: 100, expense: 50 });
    expect(calls).toBe(1);
    expect(getCachedMonthlyTotals("2:1", "2026-11", fn)).toEqual({ income: 100, expense: 50 });
    expect(calls).toBe(2);
  });
});

describe("kunci biometrik perangkat (WebAuthn)", () => {
  it("mendaftar dan memverifikasi biometrik saat PublicKeyCredential tersedia", async () => {
    localStorage.clear();
    expect(await isBiometricSupported()).toBe(false);

    vi.stubGlobal("PublicKeyCredential", {
      isUserVerifyingPlatformAuthenticatorAvailable: vi.fn().mockResolvedValue(true)
    });
    Object.defineProperty(navigator, "credentials", {
      configurable: true,
      value: {
        create: vi.fn().mockResolvedValue({ rawId: new Uint8Array([1, 2, 3, 4]).buffer }),
        get: vi.fn().mockResolvedValue({ id: "ok" })
      }
    });

    expect(await isBiometricSupported()).toBe(true);
    expect(await registerBiometricUnlock()).toBe(true);
    expect(hasBiometricUnlock()).toBe(true);
    expect(await verifyBiometricUnlock()).toBe(true);

    removeBiometricUnlock();
    expect(hasBiometricUnlock()).toBe(false);
    vi.unstubAllGlobals();
  });
});

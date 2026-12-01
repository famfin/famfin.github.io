import { beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { db, calculateBalances, type Account, type Debt, type DebtPayment } from "./db";
import { debtProgress, debtTotals, parseDebtInput, parsePaymentInput, paymentsByDebt, sortOpenDebts, type DebtFormValues } from "./debtRules";
import { saveDebt, addPayment, removePayment, restorePayment, deleteDebt, restoreDebt } from "./debtActions";
import { parseBackup } from "./backupSchema";
import { exportBackup, importBackup } from "./backup";

const TODAY = "2026-11-28";
const debt = (over: Partial<Debt> = {}): Debt => ({ id: "d1", direction: "owe", person: "Budi", principal: 1_000_000, startDate: "2026-11-01", note: "", createdAt: new Date(), ...over });
const pay = (over: Partial<DebtPayment> = {}): DebtPayment => ({ id: "p1", debtId: "d1", date: "2026-11-10", amount: 250_000, note: "", createdAt: new Date(), ...over });
const form = (over: Partial<DebtFormValues> = {}): DebtFormValues => ({ direction: "owe", person: "Budi", amount: "1000000", startDate: "2026-11-01", dueDate: "", note: "", ...over });

beforeEach(async () => { await db.delete(); await db.open(); });

describe("debtProgress", () => {
  it("sisa dan lunas dihitung dari pembayaran; persen dibulatkan", () => {
    expect(debtProgress(debt(), [], TODAY)).toMatchObject({ paid: 0, remaining: 1_000_000, percent: 0, settled: false });
    expect(debtProgress(debt(), [pay({ amount: 333_333 })], TODAY)).toMatchObject({ paid: 333_333, remaining: 666_667, percent: 33 });
    expect(debtProgress(debt(), [pay({ amount: 600_000 }), pay({ id: "p2", amount: 400_000 })], TODAY)).toMatchObject({ remaining: 0, percent: 100, settled: true });
  });
  it("jatuh tempo hanya untuk yang belum lunas dan punya tanggal", () => {
    expect(debtProgress(debt(), [], TODAY).due).toBeNull();
    expect(debtProgress(debt({ dueDate: "2026-11-20" }), [], TODAY).due).toMatchObject({ state: "overdue", days: 8 });
    expect(debtProgress(debt({ dueDate: "2026-12-03" }), [], TODAY).due?.state).toBe("soon");
    expect(debtProgress(debt({ dueDate: "2026-11-20" }), [pay({ amount: 1_000_000 })], TODAY).due).toBeNull();
  });
});

describe("debtTotals & urutan", () => {
  it("memisahkan hutang/piutang, mengabaikan yang lunas, menghitung perhatian", () => {
    const debts = [
      debt({ id: "a", dueDate: "2026-11-20" }),                       // terlambat
      debt({ id: "b", direction: "lent", principal: 500_000, dueDate: "2026-12-01" }), // segera
      debt({ id: "c", principal: 100_000 }),                           // lunas
      debt({ id: "d", dueDate: "2027-03-01", principal: 200_000 })     // jauh
    ];
    const payments = [pay({ debtId: "a", amount: 400_000 }), pay({ id: "p2", debtId: "c", amount: 100_000 })];
    expect(debtTotals(debts, payments, TODAY)).toEqual({ oweRemaining: 800_000, lentRemaining: 500_000, attention: 2, overdue: 1 });
  });
  it("paymentsByDebt terbaru dulu; sortOpenDebts: jatuh tempo dekat dulu, tanpa tanggal terakhir", () => {
    const m = paymentsByDebt([pay({ id: "x", date: "2026-11-01" }), pay({ id: "y", date: "2026-11-09" })]);
    expect(m.get("d1")!.map(p => p.id)).toEqual(["y", "x"]);
    const s = sortOpenDebts([debt({ id: "1", person: "Z" }), debt({ id: "2", person: "A", dueDate: "2026-12-10" }), debt({ id: "3", person: "B", dueDate: "2026-12-01" })]);
    expect(s.map(d => d.id)).toEqual(["3", "2", "1"]);
  });
});

describe("parseDebtInput", () => {
  it("menerima input valid dan merapikan spasi", () => {
    const r = parseDebtInput(form({ person: "  Pak   Budi ", dueDate: "2026-12-31", note: " cicil  ya " }));
    expect(r).toEqual({ ok: true, value: { direction: "owe", person: "Pak Budi", principal: 1_000_000, startDate: "2026-11-01", dueDate: "2026-12-31", note: "cicil ya" } });
  });
  it("menolak: jenis, nama, nominal, tanggal, jatuh tempo sebelum mulai, catatan panjang", () => {
    const bad: Partial<DebtFormValues>[] = [
      { direction: "x" }, { person: "  " }, { person: "a".repeat(41) },
      { amount: "0" }, { amount: "1.5" }, { amount: "-5" }, { amount: "1e6" }, { amount: "" },
      { startDate: "2026-02-31" }, { dueDate: "2026-02-31" }, { dueDate: "2026-10-31" }, { note: "n".repeat(101) }
    ];
    for (const b of bad) expect(parseDebtInput(form(b)).ok, JSON.stringify(b)).toBe(false);
  });
  it("saat mengubah, nominal tidak boleh di bawah yang sudah dibayar (tepat sama boleh)", () => {
    expect(parseDebtInput(form({ amount: "200000" }), 250_000).ok).toBe(false);
    expect(parseDebtInput(form({ amount: "250000" }), 250_000).ok).toBe(true);
  });
});

describe("parsePaymentInput", () => {
  const ok = { amount: "100000", date: "2026-11-15", note: "" };
  it("valid; menolak melebihi sisa, nol, desimal, tanggal salah, sebelum tanggal mulai", () => {
    expect(parsePaymentInput(ok, debt(), 1_000_000).ok).toBe(true);
    expect(parsePaymentInput({ ...ok, amount: "1000000" }, debt(), 1_000_000).ok).toBe(true); // tepat sisa
    for (const b of [{ amount: "1000001" }, { amount: "0" }, { amount: "1.5" }, { date: "2026-02-31" }, { date: "2026-10-31" }]) {
      expect(parsePaymentInput({ ...ok, ...b }, debt(), 1_000_000).ok, JSON.stringify(b)).toBe(false);
    }
  });
});

describe("debtActions", () => {
  it("saveDebt membuat; mengubah mempertahankan jenis & createdAt dan menghapus dueDate saat dikosongkan", async () => {
    const created = await saveDebt({ direction: "lent", person: "Sari", principal: 500_000, startDate: "2026-11-01", dueDate: "2026-12-01", note: "" });
    const updated = await saveDebt({ direction: "owe", person: "Sari B", principal: 600_000, startDate: "2026-11-01", note: "x" }, created.id);
    const row = (await db.debts.get(created.id))!;
    expect(row).toMatchObject({ direction: "lent", person: "Sari B", principal: 600_000 }); // jenis tidak berubah
    expect(row.dueDate).toBeUndefined();
    expect(row.createdAt.getTime()).toBe(created.createdAt.getTime());
    expect(updated.id).toBe(created.id);
  });
  it("saveDebt menolak menurunkan nominal di bawah total pembayaran (dicek di dalam transaksi)", async () => {
    await db.debts.add(debt()); await db.debtPayments.add(pay({ amount: 400_000 }));
    await expect(saveDebt({ direction: "owe", person: "Budi", principal: 300_000, startDate: "2026-11-01", note: "" }, "d1")).rejects.toThrow(/sudah dibayar/);
    expect((await db.debts.get("d1"))!.principal).toBe(1_000_000);
    await expect(saveDebt({ direction: "owe", person: "X", principal: 1, startDate: "2026-11-01", note: "" }, "hantu")).rejects.toThrow(/tidak ada/);
  });
  it("addPayment: tidak pernah melebihi pokok, termasuk dua pembayaran berurutan; tidak bisa sebelum tanggal mulai", async () => {
    await db.debts.add(debt());
    await addPayment("d1", { amount: 700_000, date: "2026-11-10", note: "" });
    await expect(addPayment("d1", { amount: 400_000, date: "2026-11-11", note: "" })).rejects.toThrow(/melebihi sisa/);
    await expect(addPayment("d1", { amount: 1, date: "2026-10-01", note: "" })).rejects.toThrow(/sebelum/);
    await addPayment("d1", { amount: 300_000, date: "2026-11-12", note: "" });
    expect(await db.debtPayments.count()).toBe(2);
    await expect(addPayment("hantu", { amount: 1, date: "2026-11-12", note: "" })).rejects.toThrow(/tidak ada/);
  });
  it("restorePayment: ditolak kalau induk hilang atau sisanya sudah tidak cukup; diterima kalau muat", async () => {
    await db.debts.add(debt());
    const p = await addPayment("d1", { amount: 600_000, date: "2026-11-10", note: "" });
    await removePayment(p.id);
    await addPayment("d1", { amount: 700_000, date: "2026-11-11", note: "" });
    expect((await restorePayment(p)).ok).toBe(false); // sisa 300k < 600k
    expect(await db.debtPayments.count()).toBe(1);
    await db.debtPayments.clear();
    expect((await restorePayment(p)).ok).toBe(true);
    await db.debts.clear();
    await db.debtPayments.clear();
    expect((await restorePayment(p)).ok).toBe(false);
  });
  it("deleteDebt menghapus catatan + pembayaran atomik; restoreDebt mengembalikan keduanya", async () => {
    await db.debts.bulkAdd([debt(), debt({ id: "d2" })]);
    await db.debtPayments.bulkAdd([pay(), pay({ id: "p2" }), pay({ id: "p3", debtId: "d2" })]);
    const deleted = await deleteDebt("d1");
    expect(deleted!.payments).toHaveLength(2);
    expect(await db.debts.count()).toBe(1);
    expect(await db.debtPayments.toArray()).toHaveLength(1); // milik d2 aman
    expect((await restoreDebt(deleted!)).ok).toBe(true);
    expect(await db.debtPayments.count()).toBe(3);
    expect(await deleteDebt("hantu")).toBeNull();
  });
  it("kegagalan di tengah penghapusan tidak meninggalkan data setengah jadi", async () => {
    await db.debts.add(debt()); await db.debtPayments.add(pay());
    vi.spyOn(db.debts, "delete").mockImplementationOnce(() => { throw new Error("boom"); });
    await expect(deleteDebt("d1")).rejects.toThrow("boom");
    expect(await db.debts.count()).toBe(1);
    expect(await db.debtPayments.count()).toBe(1); // pembayaran ikut dibatalkan
    vi.restoreAllMocks();
  });
  it("hutang TIDAK mengubah saldo rekening (buku terpisah)", async () => {
    const a: Account = { id: "a", name: "a", type: "bank", initialBalance: 1_000, isActive: true, createdAt: new Date() };
    await db.accounts.add(a); await db.debts.add(debt());
    await addPayment("d1", { amount: 500, date: "2026-11-10", note: "" });
    expect(calculateBalances(await db.accounts.toArray(), await db.transactions.toArray())[0].balance).toBe(1_000);
    expect(await db.transactions.count()).toBe(0);
  });
});

describe("migrasi database v4 -> v5", () => {
  it("data v4 utuh; tabel hutang baru bisa dipakai", async () => {
    await db.delete();
    const legacy = new Dexie("family_finance_db");
    legacy.version(1).stores({ accounts: "id, name, type, isActive", categories: "id, name, type, isActive", transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]" });
    legacy.version(2).stores({ budgetItems: "id, month, &[month+categoryId]" });
    legacy.version(3).stores({ recurringRules: "id, nextDueDate, isActive" });
    legacy.version(4).stores({ savingsGoals: "id, accountId, status" });
    await legacy.open();
    await legacy.table("accounts").add({ id: "a", name: "a", type: "bank", initialBalance: 77, isActive: true, createdAt: new Date() });
    await legacy.table("savingsGoals").add({ id: "g", name: "G", targetAmount: 5, accountId: "a", status: "active", createdAt: new Date() });
    legacy.close();
    await db.open();
    expect((await db.accounts.get("a"))!.initialBalance).toBe(77);
    expect(await db.savingsGoals.count()).toBe(1);
    expect(await db.debts.count()).toBe(0);
    await db.debts.add(debt()); await db.debtPayments.add(pay());
    expect(await db.debtPayments.where("debtId").equals("d1").count()).toBe(1);
  });
});

describe("backup & hutang", () => {
  const iso = new Date(2026, 10, 20).toISOString();
  const d = (over: object = {}) => ({ ...debt(), createdAt: iso, ...over });
  const p = (over: object = {}) => ({ ...pay(), createdAt: iso, ...over });
  const doc = (debts?: unknown, debtPayments?: unknown) => JSON.stringify({
    app: "FamFin", version: 1,
    data: { accounts: [], categories: [], transactions: [], ...(debts === undefined ? {} : { debts }), ...(debtPayments === undefined ? {} : { debtPayments }) }
  });

  it("backup lama (tanpa hutang) valid -> kosong; backup valid diterima", () => {
    const old = parseBackup(doc());
    expect(old.debts).toEqual([]); expect(old.debtPayments).toEqual([]);
    const ok = parseBackup(doc([d()], [p(), p({ id: "p2", amount: 750_000 })])); // total tepat = pokok
    expect(ok.debts).toHaveLength(1); expect(ok.debtPayments).toHaveLength(2);
    expect(ok.debts[0].createdAt).toBeInstanceOf(Date);
  });
  it("menolak data rusak", () => {
    const bad: [string, unknown, unknown][] = [
      ["nominal nol", [d({ principal: 0 })], []], ["nominal desimal", [d({ principal: 1.5 })], []],
      ["jenis salah", [d({ direction: "x" })], []], ["nama kosong", [d({ person: "" })], []],
      ["tanggal mustahil", [d({ startDate: "2026-02-31" })], []], ["jatuh tempo sebelum mulai", [d({ dueDate: "2026-10-01" })], []],
      ["ID hutang ganda", [d(), d()], []], ["ID pembayaran ganda", [d()], [p(), p()]],
      ["pembayaran yatim", [d()], [p({ debtId: "hantu" })]],
      ["pembayaran melebihi pokok", [d()], [p({ amount: 600_000 }), p({ id: "p2", amount: 500_000 })]],
      ["pembayaran nol", [d()], [p({ amount: 0 })]], ["tanggal pembayaran salah", [d()], [p({ date: "x" })]]
    ];
    for (const [name, debts, payments] of bad) expect(() => parseBackup(doc(debts, payments)), name).toThrow();
  });
  it("export memuat hutang; restore mengganti; backup lama mengosongkan; file rusak tidak menghapus apa pun", async () => {
    await db.debts.add(debt()); await db.debtPayments.add(pay());
    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await exportBackup();
    const exported = JSON.parse(await captured!.text());
    expect(exported.data.debts).toHaveLength(1); expect(exported.data.debtPayments).toHaveLength(1);
    await db.debts.clear(); await db.debtPayments.clear();
    await importBackup(new File([JSON.stringify(exported)], "b.json"));
    expect((await db.debts.get("d1"))!.createdAt).toBeInstanceOf(Date);
    expect(await db.debtPayments.count()).toBe(1);
    await importBackup(new File([doc()], "lama.json"));
    expect(await db.debts.count()).toBe(0); expect(await db.debtPayments.count()).toBe(0);
    await db.debts.add(debt({ id: "aman" }));
    await expect(importBackup(new File([doc([d({ principal: 0 })])], "rusak.json"))).rejects.toThrow();
    expect(await db.debts.count()).toBe(1);
    vi.restoreAllMocks();
  });
});

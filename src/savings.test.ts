import { beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { db, calculateBalances, type Account, type SavingsGoal } from "./db";
import { goalProgress, freeAccounts, parseGoalInput, NEW_ACCOUNT, type GoalFormValues } from "./savingsRules";
import { archiveBlocker, parseAccountInput } from "./accountRules";
import { createGoal, updateGoal, markGoalDone, reopenGoal, deleteGoal, restoreGoal } from "./savingsActions";
import { parseBackup } from "./backupSchema";
import { exportBackup, importBackup } from "./backup";

const acc = (id: string, over: Partial<Account> = {}): Account => ({ id, name: id, type: "bank", initialBalance: 0, isActive: true, createdAt: new Date(), ...over });
const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({ id: "g1", name: "Dana Darurat", targetAmount: 10_000_000, accountId: "s", status: "active", createdAt: new Date(), ...over });
const TODAY = "2026-11-21";

describe("goalProgress", () => {
  it("progres = saldo rekening; saldo negatif dianggap 0; persen dibulatkan; bisa > 100", () => {
    expect(goalProgress(goal(), 2_500_000, TODAY)).toMatchObject({ saved: 2_500_000, percent: 25, remaining: 7_500_000, reached: false });
    expect(goalProgress(goal(), -500, TODAY)).toMatchObject({ saved: 0, percent: 0, remaining: 10_000_000 });
    expect(goalProgress(goal(), 3_333_333, TODAY).percent).toBe(33);
    expect(goalProgress(goal(), 12_000_000, TODAY)).toMatchObject({ percent: 120, remaining: 0, reached: true });
    expect(goalProgress(goal(), 10_000_000, TODAY).reached).toBe(true); // tepat target = tercapai
  });
  it("setoran per bulan: bulan kalender sampai target, minimal 1, dibulatkan ke atas", () => {
    const g = (targetDate: string) => goal({ targetDate });
    expect(goalProgress(g("2027-02-21"), 0, TODAY)).toMatchObject({ monthsLeft: 3, perMonth: 3_333_334 });
    expect(goalProgress(g("2026-11-30"), 4_000_000, TODAY)).toMatchObject({ monthsLeft: 1, perMonth: 6_000_000 }); // bulan yang sama
    expect(goalProgress(g("2026-12-01"), 0, TODAY)).toMatchObject({ monthsLeft: 1 });
    expect(goalProgress(g("2027-11-21"), 0, TODAY).monthsLeft).toBe(12);
  });
  it("tanpa tanggal / sudah tercapai: tidak ada perkiraan; tanggal lewat & belum tercapai: overdue", () => {
    expect(goalProgress(goal(), 0, TODAY)).toMatchObject({ monthsLeft: null, perMonth: null, overdue: false });
    expect(goalProgress(goal({ targetDate: "2027-02-21" }), 10_000_000, TODAY)).toMatchObject({ perMonth: null, overdue: false });
    expect(goalProgress(goal({ targetDate: "2026-11-01" }), 1, TODAY)).toMatchObject({ overdue: true, perMonth: null });
    expect(goalProgress(goal({ targetDate: "2026-11-01" }), 10_000_000, TODAY).overdue).toBe(false); // sudah tercapai
  });
});

describe("freeAccounts & parseGoalInput", () => {
  const accounts = [acc("s"), acc("t"), acc("z", { isActive: false })];
  const goals = [goal({ id: "g1", accountId: "s" }), goal({ id: "g2", name: "Selesai", accountId: "t", status: "done" })];
  const form = (over: Partial<GoalFormValues> = {}): GoalFormValues => ({ name: "Liburan", targetAmount: "5000000", accountId: NEW_ACCOUNT, targetDate: "", ...over });
  const parse = (over: Partial<GoalFormValues> = {}, editing?: SavingsGoal) => parseGoalInput(form(over), accounts, goals, TODAY, editing);

  it("freeAccounts: aktif dan belum dipakai target AKTIF; target selesai membebaskan rekening; edit mengecualikan dirinya", () => {
    expect(freeAccounts(accounts, goals).map(a => a.id)).toEqual(["t"]);
    expect(freeAccounts(accounts, goals, "g1").map(a => a.id)).toEqual(["s", "t"]);
  });
  it("menerima input valid (rekening baru / rekening bebas), merapikan nama, tanggal opsional", () => {
    expect(parse({ name: "  Dana   Liburan " })).toMatchObject({ ok: true, value: { name: "Dana Liburan", targetAmount: 5_000_000, accountId: NEW_ACCOUNT } });
    expect(parse({ accountId: "t", targetDate: "2027-01-31" })).toMatchObject({ ok: true, value: { accountId: "t", targetDate: "2027-01-31" } });
    expect((parse() as { ok: true; value: object }).value).not.toHaveProperty("targetDate");
  });
  it("menolak nama kosong/panjang/duplikat target aktif (target selesai boleh sama), nominal buruk", () => {
    for (const bad of [{ name: " " }, { name: "x".repeat(41) }, { name: "dana darurat" }, { targetAmount: "0" }, { targetAmount: "-1" }, { targetAmount: "1.5" }, { targetAmount: "" }, { targetAmount: "1e3" }]) {
      expect(parse(bad).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(parse({ name: "Selesai" }).ok).toBe(true);
  });
  it("menolak rekening yang dipakai target lain, diarsipkan, atau tidak ada; edit boleh tetap di rekeningnya sendiri", () => {
    for (const id of ["s", "z", "hantu"]) expect(parse({ accountId: id }).ok, id).toBe(false);
    expect(parse({ name: "Dana Darurat", accountId: "s" }, goals[0]).ok).toBe(true);
  });
  it("tanggal: tidak valid & lampau ditolak untuk target baru; target lama boleh mempertahankan tanggal lampau, tapi tidak mengubah ke lampau", () => {
    for (const d of ["2026-02-31", "kemarin", "2026-11-20"]) expect(parse({ targetDate: d }).ok, d).toBe(false);
    expect(parse({ targetDate: TODAY }).ok).toBe(true); // hari ini boleh
    const old = goal({ targetDate: "2026-01-01" });
    expect(parse({ name: "Dana Darurat", accountId: "s", targetDate: "2026-01-01" }, old).ok).toBe(true);
    expect(parse({ name: "Dana Darurat", accountId: "s", targetDate: "2026-02-02" }, old).ok).toBe(false);
  });
});

describe("rekening yang dipakai target tidak boleh diarsipkan", () => {
  const all = [acc("a"), acc("b")];
  it("target aktif memblokir; target selesai tidak", () => {
    expect(archiveBlocker({ id: "a", balance: 0 }, all, [goal({ accountId: "a" })])).toMatch(/dipakai target tabungan "Dana Darurat"/);
    expect(archiveBlocker({ id: "a", balance: 0 }, all, [goal({ accountId: "a", status: "done" })])).toBeNull();
    expect(archiveBlocker({ id: "a", balance: 0 }, all)).toBeNull(); // pemanggilan lama tanpa goals tetap jalan
  });
});

describe("aksi tabungan (database)", () => {
  beforeEach(async () => { await db.delete(); await db.open(); await db.accounts.bulkAdd([acc("s"), acc("t"), acc("z", { isActive: false })]); });
  const parsed = (over = {}) => ({ name: "Liburan", targetAmount: 5_000_000, accountId: "s", ...over });
  const newAcc = () => { const r = parseAccountInput({ name: "Liburan", type: "bank", initialBalance: "" }, []); if (!r.ok) throw new Error(r.error); return r.value; };

  it("createGoal dengan rekening baru: rekening + target dibuat bersama", async () => {
    const g = await createGoal(parsed({ accountId: NEW_ACCOUNT }), newAcc());
    const a = (await db.accounts.get(g.accountId))!;
    expect(a).toMatchObject({ name: "Liburan", type: "bank", initialBalance: 0, isActive: true });
    expect(g).toMatchObject({ status: "active", targetAmount: 5_000_000 });
    expect(await db.accounts.count()).toBe(4);
  });
  it("ATOMIK: kalau target gagal dibuat, rekening baru ikut dibatalkan (tidak ada rekening yatim)", async () => {
    vi.spyOn(db.savingsGoals, "add").mockImplementationOnce(() => { throw new Error("boom"); });
    await expect(createGoal(parsed({ accountId: NEW_ACCOUNT }), newAcc())).rejects.toThrow("boom");
    expect(await db.accounts.count()).toBe(3);
    expect(await db.savingsGoals.count()).toBe(0);
    vi.restoreAllMocks();
  });
  it("rekening yang sudah dipakai/arsip ditolak di dalam transaksi (cek ulang), tidak ada target tercipta", async () => {
    await createGoal(parsed());
    await expect(createGoal(parsed({ name: "Lain" }))).rejects.toThrow(/sudah dipakai/);
    await expect(createGoal(parsed({ name: "Arsip", accountId: "z" }))).rejects.toThrow(/tidak aktif/);
    expect(await db.savingsGoals.count()).toBe(1);
  });
  it("updateGoal mengubah data tanpa mengubah status/createdAt; pindah ke rekening bebas; ditolak ke rekening terpakai", async () => {
    const g = await createGoal(parsed());
    const other = await createGoal(parsed({ name: "Lain", accountId: "t" }));
    const next = await updateGoal(g, parsed({ name: "Liburan 2", targetAmount: 9_000_000, targetDate: "2027-05-01" }));
    expect(next).toMatchObject({ id: g.id, name: "Liburan 2", targetAmount: 9_000_000, targetDate: "2027-05-01", status: "active" });
    expect(next.createdAt.getTime()).toBe(g.createdAt.getTime());
    await expect(updateGoal(next, parsed({ accountId: other.accountId }))).rejects.toThrow(/sudah dipakai/);
    const cleared = await updateGoal(next, parsed({ name: "Liburan 2" })); // tanpa tanggal -> tanggal dihapus
    expect("targetDate" in cleared).toBe(false);
  });
  it("selesai/buka kembali: buka kembali ditolak kalau rekeningnya sudah dipakai target aktif lain", async () => {
    const a = await createGoal(parsed());
    expect(await markGoalDone(a.id)).toEqual({ ok: true });
    await createGoal(parsed({ name: "Baru" })); // rekening "s" bebas, dipakai target baru
    expect(await reopenGoal(a.id)).toMatchObject({ ok: false, error: expect.stringMatching(/sudah dipakai target aktif lain/) });
    expect((await db.savingsGoals.get(a.id))!.status).toBe("done");
  });
  it("hapus target: rekening dan transaksi utuh; restore ditolak kalau rekening sudah dipakai target lain", async () => {
    const g = await createGoal(parsed());
    await db.transactions.add({ id: "t1", date: new Date(), type: "income", amount: 1, accountId: "s", categoryId: "inc-0", description: "x", createdAt: new Date(), updatedAt: new Date() });
    await deleteGoal(g.id);
    expect(await db.accounts.count()).toBe(3);
    expect(await db.transactions.count()).toBe(1);
    await createGoal(parsed({ name: "Pengganti" }));
    expect(await restoreGoal(g)).toMatchObject({ ok: false });
    expect(await db.savingsGoals.count()).toBe(1);
  });
  it("setoran = transfer: saldo rekening tabungan naik, TOTAL saldo tidak berubah, progres ikut naik", async () => {
    await db.accounts.update("t", { initialBalance: 6_000_000 });
    const g = await createGoal(parsed());
    await db.transactions.add({ id: "dep", date: new Date(), type: "transfer", amount: 2_000_000, accountId: "t", toAccountId: "s", description: "Setoran", createdAt: new Date(), updatedAt: new Date() });
    const bal = calculateBalances(await db.accounts.toArray(), await db.transactions.toArray());
    expect(bal.find(a => a.id === "s")!.balance).toBe(2_000_000);
    expect(bal.reduce((s, a) => s + a.balance, 0)).toBe(6_000_000); // total tetap
    expect(goalProgress(g, bal.find(a => a.id === "s")!.balance, TODAY).percent).toBe(40);
    await db.transactions.update("dep", { deletedAt: new Date() }); // setoran dihapus -> progres turun
    const after = calculateBalances(await db.accounts.toArray(), await db.transactions.toArray());
    expect(after.find(a => a.id === "s")!.balance).toBe(0);
  });
});

describe("migrasi database v3 -> v4", () => {
  it("data v3 (anggaran + tagihan) utuh; tabel target baru bisa dipakai", async () => {
    await db.delete();
    const legacy = new Dexie("family_finance_db");
    legacy.version(1).stores({ accounts: "id, name, type, isActive", categories: "id, name, type, isActive", transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]" });
    legacy.version(2).stores({ budgetItems: "id, month, &[month+categoryId]" });
    legacy.version(3).stores({ recurringRules: "id, nextDueDate, isActive" });
    await legacy.open();
    await legacy.table("accounts").add(acc("a", { initialBalance: 77 }));
    await legacy.table("budgetItems").add({ id: "b", month: "2026-11", categoryId: "exp-1", limit: 5 });
    await legacy.table("recurringRules").add({ id: "r", name: "L", amount: 1, categoryId: "exp-1", accountId: "a", frequency: "monthly", anchorDate: "2026-11-24", nextDueDate: "2026-11-24", isActive: true });
    legacy.close();
    await db.open();
    expect((await db.accounts.get("a"))!.initialBalance).toBe(77);
    expect(await db.budgetItems.count()).toBe(1);
    expect(await db.recurringRules.count()).toBe(1);
    expect(await db.savingsGoals.count()).toBe(0);
    await db.savingsGoals.add(goal({ accountId: "a" }));
    expect(await db.savingsGoals.count()).toBe(1);
  });
});

describe("backup & tabungan", () => {
  const iso = new Date(2026, 10, 20).toISOString();
  const accounts = [acc("s"), acc("t")].map(a => ({ ...a, createdAt: iso }));
  const doc = (savingsGoals?: unknown) => JSON.stringify({ app: "FamFin", version: 1, data: { accounts, categories: [], transactions: [], ...(savingsGoals === undefined ? {} : { savingsGoals }) } });
  const g = (over: object = {}) => ({ ...goal(), createdAt: iso, ...over });

  it("backup lama (tanpa savingsGoals) valid -> kosong; backup valid diterima (target selesai ganda pada satu rekening boleh)", () => {
    expect(parseBackup(doc()).savingsGoals).toEqual([]);
    expect(parseBackup(doc([g(), g({ id: "g2", name: "Lama", status: "done" }), g({ id: "g3", name: "Lama 2", status: "done", targetDate: "2026-12-31" })])).savingsGoals).toHaveLength(3);
  });
  it("menolak data rusak: nominal, tanggal, status, rekening tidak ada, ID ganda, dua target AKTIF di satu rekening", () => {
    const bad: [string, unknown][] = [
      ["nominal nol", [g({ targetAmount: 0 })]], ["nominal desimal", [g({ targetAmount: 1.5 })]],
      ["tanggal mustahil", [g({ targetDate: "2026-02-31" })]], ["status salah", [g({ status: "batal" })]],
      ["nama kosong", [g({ name: "" })]], ["rekening tidak ada", [g({ accountId: "hantu" })]],
      ["ID ganda", [g(), g({ name: "B", accountId: "t" })]],
      ["dua target aktif satu rekening", [g(), g({ id: "g2", name: "B" })]]
    ];
    for (const [name, v] of bad) expect(() => parseBackup(doc(v)), name).toThrow();
  });
  it("export memuat target; restore mengganti; backup lama mengosongkan; file rusak tidak menghapus apa pun", async () => {
    await db.delete(); await db.open();
    await db.accounts.bulkAdd([acc("s"), acc("t")]); await db.savingsGoals.add(goal());
    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await exportBackup();
    const exported = JSON.parse(await captured!.text());
    expect(exported.data.savingsGoals).toHaveLength(1);
    await db.savingsGoals.clear();
    await importBackup(new File([JSON.stringify(exported)], "b.json"));
    expect((await db.savingsGoals.get("g1"))!.createdAt).toBeInstanceOf(Date);
    await importBackup(new File([doc()], "lama.json"));
    expect(await db.savingsGoals.count()).toBe(0);
    await db.savingsGoals.add(goal({ id: "aman" }));
    await expect(importBackup(new File([doc([g({ targetAmount: 0 })])], "rusak.json"))).rejects.toThrow();
    expect(await db.savingsGoals.count()).toBe(1);
    vi.restoreAllMocks();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { db, calculateBalances, type Account, type Category, type RecurringRule } from "./db";
import {
  isDateKey, occurrence, nextOccurrenceAfter, billStatus, describeDue, upcomingBills, parseRuleInput, type RuleFormValues
} from "./recurringRules";
import { payBill, undoPay, skipBill, undoSkip, saveRule, setRuleActive } from "./recurringActions";
import { parseBackup } from "./backupSchema";
import { exportBackup, importBackup } from "./backup";
import { parseTransactionInput } from "./transactionRules";

const accounts: Account[] = [
  { id: "a", name: "Bank", type: "bank", initialBalance: 1_000_000, isActive: true, createdAt: new Date() },
  { id: "z", name: "Lama", type: "bank", initialBalance: 0, isActive: false, createdAt: new Date() }
];
const cats: Category[] = [
  { id: "exp-4", name: "Tagihan Rumah", type: "expense", isActive: true },
  { id: "inc-0", name: "Gaji", type: "income", isActive: true }
];
const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1", name: "Listrik", amount: 450_000, categoryId: "exp-4", accountId: "a", frequency: "monthly",
  anchorDate: "2026-11-24", nextDueDate: "2026-11-24", isActive: true, ...over
});
const expenseTx = (date: string, amount = 450_000) => {
  const r = parseTransactionInput({ type: "expense", date, amount: String(amount), accountId: "a", toAccountId: "", categoryId: "exp-4", description: "Listrik" }, accounts, cats);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("tanggal jadwal", () => {
  it("isDateKey menolak tanggal mustahil dan format salah", () => {
    for (const bad of ["2026-02-31", "2026-2-1", "", "2026-13-01", "26-11-01", "2026/11/01"]) expect(isDateKey(bad), bad).toBe(false);
    for (const ok of ["2026-02-28", "2028-02-29", "2026-12-31"]) expect(isDateKey(ok), ok).toBe(true);
    expect(isDateKey("2027-02-29")).toBe(false); // bukan tahun kabisat
  });

  it("bulanan tanggal 31: tidak 'terjebak' di tanggal 28 setelah Februari (dihitung dari anchor)", () => {
    const seq: string[] = [];
    let cur = "2026-01-31";
    for (let i = 0; i < 5; i++) { cur = nextOccurrenceAfter("2026-01-31", "monthly", cur); seq.push(cur); }
    expect(seq).toEqual(["2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31", "2026-06-30"]);
    expect(nextOccurrenceAfter("2026-01-31", "monthly", "2026-12-31")).toBe("2027-01-31");
  });

  it("tahun kabisat: 31 Jan -> 29 Feb 2028; tahunan 29 Feb -> 28 Feb tahun biasa, kembali 29 Feb di tahun kabisat", () => {
    expect(nextOccurrenceAfter("2028-01-31", "monthly", "2028-01-31")).toBe("2028-02-29");
    expect(nextOccurrenceAfter("2028-02-29", "yearly", "2028-02-29")).toBe("2029-02-28");
    expect(nextOccurrenceAfter("2028-02-29", "yearly", "2031-02-28")).toBe("2032-02-29");
  });

  it("mingguan: +7 hari, tetap di hari yang sama dalam seminggu walau tertinggal jauh", () => {
    expect(nextOccurrenceAfter("2026-11-02", "weekly", "2026-11-02")).toBe("2026-11-09");
    const far = nextOccurrenceAfter("2026-11-02", "weekly", "2028-11-01");
    expect(far > "2028-11-01").toBe(true);
    expect(occurrence("2026-11-02", "weekly", 0)).toBe("2026-11-02");
    expect(new Date(far + "T12:00:00").getDay()).toBe(new Date("2026-11-02T12:00:00").getDay());
  });

  it("jika 'after' sebelum anchor -> anchor itu sendiri", () => {
    expect(nextOccurrenceAfter("2026-12-01", "monthly", "2026-01-01")).toBe("2026-12-01");
  });
});

describe("status jatuh tempo", () => {
  const today = "2026-11-21";
  it("terlambat / hari ini / segera (<= 7 hari) / nanti", () => {
    expect(billStatus("2026-11-20", today)).toEqual({ state: "overdue", days: 1 });
    expect(billStatus("2026-11-21", today)).toEqual({ state: "today", days: 0 });
    expect(billStatus("2026-11-22", today)).toEqual({ state: "soon", days: 1 });
    expect(billStatus("2026-11-28", today)).toEqual({ state: "soon", days: 7 });
    expect(billStatus("2026-11-29", today)).toEqual({ state: "later", days: 8 });
  });
  it("melewati pergantian tahun", () => {
    expect(billStatus("2027-01-02", "2026-12-30")).toEqual({ state: "soon", days: 3 });
    expect(billStatus("2026-12-31", "2027-01-01")).toEqual({ state: "overdue", days: 1 });
  });
  it("describeDue", () => {
    expect(describeDue({ state: "overdue", days: 3 })).toBe("Terlambat 3 hari");
    expect(describeDue({ state: "today", days: 0 })).toBe("Jatuh tempo hari ini");
    expect(describeDue({ state: "soon", days: 1 })).toBe("Besok");
    expect(describeDue({ state: "later", days: 12 })).toBe("12 hari lagi");
  });
  it("upcomingBills: hanya aktif & tidak 'nanti', urut paling mendesak", () => {
    const list = upcomingBills([
      rule({ id: "1", name: "Z", nextDueDate: "2026-11-25" }),
      rule({ id: "2", name: "A", nextDueDate: "2026-11-19" }),
      rule({ id: "3", name: "Dijeda", nextDueDate: "2026-11-20", isActive: false }),
      rule({ id: "4", name: "Jauh", nextDueDate: "2026-12-30" }),
      rule({ id: "5", name: "B", nextDueDate: "2026-11-21" })
    ], today);
    expect(list.map(b => b.rule.id)).toEqual(["2", "5", "1"]);
  });
});

describe("parseRuleInput", () => {
  const form = (over: Partial<RuleFormValues> = {}): RuleFormValues => ({ name: "Listrik", amount: "450000", categoryId: "exp-4", accountId: "a", frequency: "monthly", dueDate: "2026-11-24", ...over });
  const parse = (over: Partial<RuleFormValues> = {}) => parseRuleInput(form(over), accounts, cats);
  it("menerima input valid dan merapikan nama", () => {
    expect(parse({ name: "  Internet   Rumah " })).toMatchObject({ ok: true, value: { name: "Internet Rumah", amount: 450000, frequency: "monthly" } });
  });
  it("menolak nama kosong/terlalu panjang, nominal buruk, kategori income, rekening arsip, frekuensi & tanggal tak valid", () => {
    const bad: Partial<RuleFormValues>[] = [
      { name: "  " }, { name: "x".repeat(41) },
      { amount: "0" }, { amount: "-1" }, { amount: "1.5" }, { amount: "" }, { amount: "1e3" },
      { categoryId: "inc-0" }, { categoryId: "hantu" },
      { accountId: "z" }, { accountId: "hantu" },
      { frequency: "harian" }, { dueDate: "2026-02-31" }, { dueDate: "" }
    ];
    for (const b of bad) expect(parse(b).ok, JSON.stringify(b)).toBe(false);
  });
});

describe("aksi tagihan (database)", () => {
  beforeEach(async () => { await db.delete(); await db.open(); await db.accounts.bulkAdd(accounts); await db.categories.bulkAdd(cats); await db.recurringRules.add(rule()); });

  it("bayar: membuat transaksi expense biasa + memajukan jadwal dari jatuh tempo (bukan dari tanggal bayar)", async () => {
    const res = await payBill("r1", expenseTx("2026-11-20", 470_000)); // dibayar lebih awal & nominal beda
    const txs = await db.transactions.toArray();
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: "expense", amount: 470_000, accountId: "a", categoryId: "exp-4", description: "Listrik" });
    expect(res.nextDueDate).toBe("2026-12-24");
    const r = (await db.recurringRules.get("r1"))!;
    expect(r.nextDueDate).toBe("2026-12-24");
    expect(r.lastPaidAt).toBe("2026-11-20");
    expect(r.amount).toBe(450_000); // nominal perkiraan tidak berubah
    expect(r.anchorDate).toBe("2026-11-24");
  });

  it("transaksi hasil bayar mengurangi saldo seperti transaksi biasa", async () => {
    await payBill("r1", expenseTx("2026-11-24"));
    const bal = calculateBalances(await db.accounts.toArray(), await db.transactions.toArray());
    expect(bal.find(a => a.id === "a")!.balance).toBe(1_000_000 - 450_000);
  });

  it("bayar dua kali = maju dua periode; tidak ada duplikasi jatuh tempo yang sama", async () => {
    await payBill("r1", expenseTx("2026-11-24"));
    await payBill("r1", expenseTx("2026-12-24"));
    expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe("2027-01-24");
    expect(await db.transactions.count()).toBe(2);
  });

  it("tagihan hilang atau dijeda -> ditolak dan TIDAK ada transaksi tercipta", async () => {
    await expect(payBill("hantu", expenseTx("2026-11-24"))).rejects.toThrow(/sudah tidak ada/);
    await db.recurringRules.update("r1", { isActive: false });
    await expect(payBill("r1", expenseTx("2026-11-24"))).rejects.toThrow(/dijeda/);
    expect(await db.transactions.count()).toBe(0);
  });

  it("ATOMIK: kalau memajukan jadwal gagal, transaksi ikut dibatalkan (tidak ada saldo ganda)", async () => {
    vi.spyOn(db.recurringRules, "update").mockImplementationOnce(() => { throw new Error("boom"); });
    await expect(payBill("r1", expenseTx("2026-11-24"))).rejects.toThrow("boom");
    expect(await db.transactions.count()).toBe(0);
    expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe("2026-11-24");
    vi.restoreAllMocks();
  });

  it("undoPay: menghapus transaksi dan mengembalikan jadwal + lastPaidAt (properti benar-benar hilang)", async () => {
    const res = await payBill("r1", expenseTx("2026-11-24"));
    expect(await undoPay(res)).toEqual({ ok: true });
    expect(await db.transactions.count()).toBe(0);
    const r = (await db.recurringRules.get("r1"))!;
    expect(r.nextDueDate).toBe("2026-11-24");
    expect("lastPaidAt" in r).toBe(false);
  });

  it("undoPay mengembalikan lastPaidAt sebelumnya kalau ada", async () => {
    await db.recurringRules.update("r1", { lastPaidAt: "2026-10-24" });
    const res = await payBill("r1", expenseTx("2026-11-24"));
    await undoPay(res);
    expect((await db.recurringRules.get("r1"))!.lastPaidAt).toBe("2026-10-24");
  });

  it("undoPay ditolak kalau transaksi sudah diedit, dihapus (sampah), atau jadwal sudah berpindah", async () => {
    let res = await payBill("r1", expenseTx("2026-11-24"));
    await db.transactions.update(res.txId, { amount: 1, updatedAt: new Date(res.savedAt.getTime() + 5000) });
    expect(await undoPay(res)).toMatchObject({ ok: false });
    expect(await db.transactions.count()).toBe(1);

    await db.transactions.clear(); await db.recurringRules.update("r1", { nextDueDate: "2026-11-24" });
    res = await payBill("r1", expenseTx("2026-11-24"));
    await db.transactions.update(res.txId, { deletedAt: new Date() });
    expect(await undoPay(res)).toMatchObject({ ok: false, error: expect.stringMatching(/diubah atau dihapus/) });

    await db.transactions.clear(); await db.recurringRules.update("r1", { nextDueDate: "2026-11-24" });
    res = await payBill("r1", expenseTx("2026-11-24"));
    await skipBill("r1"); // jadwal sudah maju lagi
    expect(await undoPay(res)).toMatchObject({ ok: false, error: expect.stringMatching(/Jadwal tagihan sudah berubah/) });
    expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe("2027-01-24");
  });

  it("lewati: jadwal maju tanpa transaksi; undoSkip mengembalikan, ditolak kalau jadwal sudah berubah", async () => {
    const res = await skipBill("r1");
    expect(res).toMatchObject({ previousDue: "2026-11-24", nextDueDate: "2026-12-24" });
    expect(await db.transactions.count()).toBe(0);
    expect(await undoSkip(res)).toEqual({ ok: true });
    expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe("2026-11-24");

    const res2 = await skipBill("r1");
    await skipBill("r1");
    expect(await undoSkip(res2)).toMatchObject({ ok: false });
  });

  it("saveRule: baru -> anchor = jatuh tempo; edit nominal mempertahankan anchor; ganti tanggal atau frekuensi memulai ulang anchor", async () => {
    const parsed = (over = {}) => ({ name: "Kontrakan", amount: 2_000_000, categoryId: "exp-4", accountId: "a", frequency: "monthly" as const, dueDate: "2026-01-31", ...over });
    const created = await saveRule(parsed());
    expect(created).toMatchObject({ anchorDate: "2026-01-31", nextDueDate: "2026-01-31", isActive: true });

    await db.recurringRules.update(created.id, { nextDueDate: "2026-03-31", lastPaidAt: "2026-02-28" });
    const cur = (await db.recurringRules.get(created.id))!;
    const edited = await saveRule(parsed({ amount: 2_100_000, dueDate: "2026-03-31" }), cur);
    expect(edited).toMatchObject({ id: created.id, amount: 2_100_000, anchorDate: "2026-01-31", nextDueDate: "2026-03-31", lastPaidAt: "2026-02-28" });

    expect((await saveRule(parsed({ dueDate: "2026-04-15" }), cur)).anchorDate).toBe("2026-04-15");
    expect((await saveRule(parsed({ dueDate: "2026-03-31", frequency: "weekly" }), cur)).anchorDate).toBe("2026-03-31");
    expect(await db.recurringRules.count()).toBe(2); // r1 awal + 1 (edit memakai id yang sama)
  });

  it("aktifkan kembali: jatuh tempo lampau digulirkan ke kemunculan berikutnya mulai hari ini (tidak jadi tumpukan terlambat)", async () => {
    await db.recurringRules.update("r1", { isActive: false, anchorDate: "2026-01-15", nextDueDate: "2026-03-15" });
    expect((await setRuleActive("r1", true, "2026-11-21")).nextDueDate).toBe("2026-12-15");
    await db.recurringRules.update("r1", { isActive: false, nextDueDate: "2026-03-15" });
    expect((await setRuleActive("r1", true, "2026-11-15")).nextDueDate).toBe("2026-11-15"); // hari ini masih dihitung
    await db.recurringRules.update("r1", { isActive: false, nextDueDate: "2027-02-15" });
    expect((await setRuleActive("r1", true, "2026-11-21")).nextDueDate).toBe("2027-02-15"); // belum lewat: tidak diubah
    expect((await setRuleActive("r1", false, "2026-11-21")).isActive).toBe(false);
  });
});

describe("migrasi database v2 -> v3", () => {
  it("data v2 (termasuk anggaran) utuh; tabel tagihan baru bisa dipakai", async () => {
    await db.delete();
    const legacy = new Dexie("family_finance_db");
    legacy.version(1).stores({
      accounts: "id, name, type, isActive", categories: "id, name, type, isActive",
      transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]"
    });
    legacy.version(2).stores({ budgetItems: "id, month, &[month+categoryId]" });
    await legacy.open();
    await legacy.table("accounts").add(accounts[0]);
    await legacy.table("budgetItems").add({ id: "b", month: "2026-11", categoryId: "exp-4", limit: 5000 });
    legacy.close();

    await db.open();
    expect(await db.accounts.count()).toBe(1);
    expect((await db.budgetItems.get("b"))!.limit).toBe(5000);
    expect(await db.recurringRules.count()).toBe(0);
    await db.recurringRules.add(rule());
    expect(await db.recurringRules.count()).toBe(1);
  });
});

describe("backup & tagihan rutin", () => {
  const iso = new Date(2026, 10, 20).toISOString();
  const doc = (recurringRules?: unknown) => JSON.stringify({
    app: "FamFin", version: 1,
    data: { accounts: accounts.map(a => ({ ...a, createdAt: iso })), categories: cats, transactions: [], ...(recurringRules === undefined ? {} : { recurringRules }) }
  });
  const r = (over: object = {}) => ({ ...rule(), ...over });

  it("backup lama (tanpa recurringRules) tetap valid -> kosong; backup valid diterima", () => {
    expect(parseBackup(doc()).recurringRules).toEqual([]);
    expect(parseBackup(doc([r(), r({ id: "r2", lastPaidAt: "2026-10-24", frequency: "weekly" })])).recurringRules).toHaveLength(2);
  });
  it("menolak data rusak", () => {
    const bad: [string, unknown][] = [
      ["tanggal mustahil", [r({ nextDueDate: "2026-02-31" })]],
      ["anchor salah format", [r({ anchorDate: "24-11-2026" })]],
      ["lastPaidAt salah", [r({ lastPaidAt: "kemarin" })]],
      ["nominal nol", [r({ amount: 0 })]],
      ["frekuensi salah", [r({ frequency: "harian" })]],
      ["rekening tidak ada", [r({ accountId: "hantu" })]],
      ["kategori tidak ada", [r({ categoryId: "hantu" })]],
      ["kategori income", [r({ categoryId: "inc-0" })]],
      ["ID ganda", [r(), r()]]
    ];
    for (const [name, v] of bad) expect(() => parseBackup(doc(v)), name).toThrow();
  });

  it("export memuat tagihan; restore mengganti yang lama; restore backup lama mengosongkan; file rusak tidak menghapus apa pun", async () => {
    await db.delete(); await db.open();
    await db.accounts.bulkAdd(accounts); await db.categories.bulkAdd(cats); await db.recurringRules.add(rule());
    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await exportBackup();
    const exported = JSON.parse(await captured!.text());
    expect(exported.data.recurringRules).toEqual([rule()]);

    await db.recurringRules.clear();
    await importBackup(new File([JSON.stringify(exported)], "b.json"));
    expect((await db.recurringRules.toArray()).map(x => x.id)).toEqual(["r1"]);

    await importBackup(new File([doc()], "lama.json"));
    expect(await db.recurringRules.count()).toBe(0);

    await db.recurringRules.add(rule({ id: "aman" }));
    await expect(importBackup(new File([doc([r({ amount: 0 })])], "rusak.json"))).rejects.toThrow();
    expect(await db.recurringRules.count()).toBe(1);
    vi.restoreAllMocks();
  });
});

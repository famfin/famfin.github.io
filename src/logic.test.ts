import { beforeEach, describe, expect, it } from "vitest";
import { db, calculateBalances, type Account, type Transaction } from "./db";
import { parseAccountInput, archiveBlocker, restoreBlocker } from "./accountRules";
import { backupStatus, describeLastBackup, markBackupDone, getLastBackupAt } from "./storage";
import { parseBackup } from "./backupSchema";
import { importBackup } from "./backup";
import { todayLocal, monthKeyLocal, dateInputValue } from "./dateUtils";
import { parseTransactionInput, buildTransaction, type TransactionFormValues } from "./transactionRules";
import type { Category } from "./db";

const D = new Date("2026-11-20T05:00:00.000Z");
const acc = (id: string, over: Partial<Account> = {}): Account => ({
  id, name: id, type: "bank", initialBalance: 0, isActive: true, createdAt: D, ...over
});
const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, date: D, type: "expense", amount: 1000, accountId: "a", categoryId: "exp-0",
  description: id, createdAt: D, updatedAt: D, ...over
});

describe("calculateBalances", () => {
  it("menghitung income, expense, dan kedua sisi transfer", () => {
    const res = calculateBalances(
      [acc("a", { initialBalance: 5_000_000 }), acc("b")],
      [
        tx("1", { type: "income", amount: 7_000_000, categoryId: "inc-0" }),
        tx("2", { amount: 1_000_000 }),
        tx("3", { type: "transfer", amount: 500_000, toAccountId: "b", categoryId: undefined })
      ]
    );
    expect(res.find(a => a.id === "a")!.balance).toBe(10_500_000);
    expect(res.find(a => a.id === "b")!.balance).toBe(500_000);
  });

  it("mengabaikan transaksi yang ada di sampah (soft delete)", () => {
    const res = calculateBalances([acc("a")], [tx("1", { amount: 300 }), tx("2", { amount: 999, deletedAt: D })]);
    expect(res[0].balance).toBe(-300);
  });
});

describe("parseAccountInput", () => {
  const existing = [acc("a", { name: "BCA" }), acc("b", { name: "Tunai", isActive: false })];
  const ok = (name: string, balance = "", id?: string) => parseAccountInput({ name, type: "bank", initialBalance: balance }, existing, id);

  it("menerima input valid, merapikan spasi, saldo kosong = 0", () => {
    expect(ok("  GoPay   Utama ")).toEqual({ ok: true, value: { name: "GoPay Utama", type: "bank", initialBalance: 0 } });
    expect(ok("OVO", "250000")).toMatchObject({ ok: true, value: { initialBalance: 250000 } });
  });
  it("menolak nama kosong, terlalu panjang, dan duplikat (case-insensitive, termasuk yang diarsipkan)", () => {
    expect(ok("   ").ok).toBe(false);
    expect(ok("x".repeat(41)).ok).toBe(false);
    expect(ok("bca").ok).toBe(false);
    expect(ok("TUNAI").ok).toBe(false);
  });
  it("mengizinkan nama sendiri saat edit", () => {
    expect(ok("BCA", "100", "a").ok).toBe(true);
  });
  it("menolak saldo desimal, negatif, bertitik, atau tak aman", () => {
    for (const bad of ["1.5", "-5", "1.000.000", "abc", "1e3", "9".repeat(20)]) expect(ok("Baru", bad).ok, bad).toBe(false);
  });
  it("menolak jenis tidak valid", () => {
    expect(parseAccountInput({ name: "X", type: "kripto", initialBalance: "" }, [], undefined).ok).toBe(false);
  });
});

describe("archiveBlocker & restoreBlocker", () => {
  const all = [acc("a"), acc("b"), acc("c", { isActive: false })];
  it("arsip ditolak kalau saldo tidak nol", () => {
    expect(archiveBlocker({ balance: 500 }, all)).toMatch(/Transfer dulu/);
    expect(archiveBlocker({ balance: -500 }, all)).toMatch(/Transfer dulu/);
    expect(archiveBlocker({ balance: 0 }, all)).toBeNull();
  });
  it("arsip ditolak kalau ini rekening aktif terakhir", () => {
    expect(archiveBlocker({ balance: 0 }, [acc("a"), acc("c", { isActive: false })])).toMatch(/Minimal/);
  });
  it("pemulihan ditolak kalau rekening diarsipkan atau sudah hilang", () => {
    expect(restoreBlocker({ accountId: "a" }, all)).toBeNull();
    expect(restoreBlocker({ accountId: "c" }, all)).toMatch(/Aktifkan kembali rekening "c"/);
    expect(restoreBlocker({ accountId: "a", toAccountId: "c" }, all)).toMatch(/Aktifkan kembali/);
    expect(restoreBlocker({ accountId: "zzz" }, all)).toMatch(/sudah tidak ada/);
  });
});

describe("backupStatus (pengingat backup)", () => {
  // Semua tanggal dibuat dengan konstruktor lokal supaya tes tidak bergantung zona waktu mesin.
  const now = new Date(2026, 10, 21, 10, 0);
  it("tidak mengingatkan kalau belum ada data", () => {
    expect(backupStatus(null, false, now).level).toBe("ok");
  });
  it("belum pernah backup tapi ada data -> never", () => {
    expect(backupStatus(null, true, now).level).toBe("never");
  });
  it("batas 7 hari kalender: 6 hari ok, 7 hari stale", () => {
    expect(backupStatus(new Date(2026, 10, 15, 23, 0), true, now)).toEqual({ level: "ok", days: 6 });
    expect(backupStatus(new Date(2026, 10, 14, 1, 0), true, now)).toEqual({ level: "stale", days: 7 });
  });
  it("jam sistem mundur tidak menghasilkan hari negatif", () => {
    expect(backupStatus(new Date(2026, 10, 25, 10, 0), true, now).days).toBe(0);
  });
  it("describeLastBackup", () => {
    expect(describeLastBackup(null, now)).toBe("Belum pernah di-backup");
    expect(describeLastBackup(now, now)).toMatch(/^Hari ini/);
    expect(describeLastBackup(new Date(2026, 10, 20, 9, 0), now)).toMatch(/^Kemarin/);
  });
  it("markBackupDone / getLastBackupAt round-trip lewat localStorage", () => {
    localStorage.clear();
    expect(getLastBackupAt()).toBeNull();
    markBackupDone(now);
    expect(getLastBackupAt()?.getTime()).toBe(now.getTime());
    localStorage.setItem("family_finance_last_backup_at", "rusak");
    expect(getLastBackupAt()).toBeNull();
  });
});

describe("parseBackup dengan deletedAt", () => {
  const iso = D.toISOString();
  const base = (txOver: object = {}) => JSON.stringify({
    app: "Family Finance", version: 1,
    data: {
      accounts: [{ id: "a", name: "A", type: "bank", initialBalance: 0, isActive: true, createdAt: iso }],
      categories: [{ id: "exp-0", name: "Makan", type: "expense", isActive: true }],
      transactions: [{ id: "t", date: iso, type: "expense", amount: 1000, accountId: "a", categoryId: "exp-0", description: "x", createdAt: iso, updatedAt: iso, ...txOver }]
    }
  });
  it("backup lama (tanpa deletedAt) tetap valid", () => {
    expect(parseBackup(base()).transactions[0].deletedAt).toBeUndefined();
  });
  it("deletedAt dikonversi ke Date", () => {
    expect(parseBackup(base({ deletedAt: iso })).transactions[0].deletedAt).toBeInstanceOf(Date);
  });
  it("deletedAt invalid ditolak", () => {
    expect(() => parseBackup(base({ deletedAt: "kemarin" }))).toThrow();
    expect(() => parseBackup(base({ deletedAt: null }))).toThrow();
  });
});

describe("database (fake-indexeddb)", () => {
  beforeEach(async () => { await db.delete(); await db.open(); });

  it("update deletedAt: undefined benar-benar menghapus properti (dasar fitur undo)", async () => {
    await db.transactions.add(tx("t", { deletedAt: D }));
    await db.transactions.update("t", { deletedAt: undefined });
    const row = await db.transactions.get("t");
    expect(row!.deletedAt).toBeUndefined();
    expect("deletedAt" in row!).toBe(false);
  });

  it("restore mempertahankan transaksi di sampah, dan file rusak tidak menghapus data yang ada", async () => {
    await db.accounts.add(acc("a"));
    await db.categories.add({ id: "exp-0", name: "Makan", type: "expense", isActive: true });
    await db.transactions.add(tx("keep", {}));

    const bad = new File(['{"app":"Family Finance","version":1,"data":{"accounts":[],"categories":[],"transactions":[{"id":"x"}]}}'], "bad.json");
    await expect(importBackup(bad)).rejects.toThrow(/tidak valid/);
    expect(await db.transactions.count()).toBe(1);

    const iso = D.toISOString();
    const good = new File([JSON.stringify({
      app: "Family Finance", version: 1,
      data: {
        accounts: [{ id: "z", name: "Z", type: "cash", initialBalance: 0, isActive: true, createdAt: iso }],
        categories: [{ id: "exp-0", name: "Makan", type: "expense", isActive: true }],
        transactions: [{ id: "gone", date: iso, type: "expense", amount: 5, accountId: "z", categoryId: "exp-0", description: "g", createdAt: iso, updatedAt: iso, deletedAt: iso }]
      }
    })], "good.json");
    await importBackup(good);
    expect(await db.transactions.count()).toBe(1);
    expect((await db.transactions.get("gone"))!.deletedAt).toBeInstanceOf(Date);
    expect((await db.accounts.get("z"))!.createdAt).toBeInstanceOf(Date);
  });
});

describe("dateUtils", () => {
  it("memakai tanggal lokal", () => {
    expect(todayLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(monthKeyLocal(new Date(2026, 11, 1, 0, 30))).toBe("2026-12");
  });
});


describe("parseTransactionInput", () => {
  const accounts = [acc("a"), acc("b"), acc("z", { isActive: false })];
  const categories: Category[] = [
    { id: "exp-0", name: "Makan", type: "expense", isActive: true },
    { id: "inc-0", name: "Gaji", type: "income", isActive: true }
  ];
  const form = (over: Partial<TransactionFormValues> = {}): TransactionFormValues => ({
    type: "expense", date: "2026-11-21", amount: "50000", accountId: "a", toAccountId: "", categoryId: "exp-0", description: "Makan siang", ...over
  });
  const parse = (over: Partial<TransactionFormValues> = {}) => parseTransactionInput(form(over), accounts, categories);

  it("menerima expense valid; tanggal jam 12:00 lokal", () => {
    const r = parse();
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toMatchObject({ type: "expense", amount: 50000, accountId: "a", categoryId: "exp-0", description: "Makan siang" });
      expect(dateInputValue(r.value.date)).toBe("2026-11-21");
      expect(r.value.date.getHours()).toBe(12);
    }
  });
  it("keterangan kosong diberi default sesuai jenis", () => {
    expect(parse({ description: "  " })).toMatchObject({ value: { description: "Transaksi" } });
    expect(parse({ type: "transfer", toAccountId: "b", categoryId: "", description: "" })).toMatchObject({ value: { description: "Transfer antar rekening" } });
  });
  it("menolak nominal nol, negatif, desimal, kosong, notasi ilmiah, dan terlalu besar", () => {
    for (const bad of ["0", "-1", "1.5", "", "1e3", "9".repeat(20)]) expect(parse({ amount: bad }).ok, bad).toBe(false);
  });
  it("menolak tanggal tidak valid (termasuk 31 Februari)", () => {
    for (const bad of ["", "21-11-2026", "2026-02-31", "2026-13-01"]) expect(parse({ date: bad }).ok, bad).toBe(false);
  });
  it("menolak rekening yang diarsipkan atau tidak ada", () => {
    expect(parse({ accountId: "z" }).ok).toBe(false);
    expect(parse({ accountId: "tidak-ada" }).ok).toBe(false);
  });
  it("transfer: tujuan wajib, beda dari asal, dan aktif", () => {
    const t = (over: Partial<TransactionFormValues>) => parse({ type: "transfer", categoryId: "", ...over });
    expect(t({ toAccountId: "b" }).ok).toBe(true);
    expect(t({ toAccountId: "" }).ok).toBe(false);
    expect(t({ toAccountId: "a" }).ok).toBe(false);
    expect(t({ toAccountId: "z" }).ok).toBe(false);
  });
  it("non-transfer: kategori wajib dan harus cocok jenisnya", () => {
    expect(parse({ categoryId: "" }).ok).toBe(false);
    expect(parse({ categoryId: "hantu" }).ok).toBe(false);
    expect(parse({ type: "income" }).ok).toBe(false); // exp-0 bukan kategori income
    expect(parse({ type: "income", categoryId: "inc-0" }).ok).toBe(true);
  });
});

describe("buildTransaction", () => {
  const meta = { id: "t", createdAt: D, updatedAt: D };
  const base = { date: D, amount: 10, accountId: "a", description: "d" };
  it("transfer tidak membawa categoryId; non-transfer tidak membawa toAccountId", () => {
    const tr = buildTransaction({ ...base, type: "transfer", toAccountId: "b", categoryId: "exp-0" }, meta);
    expect("categoryId" in tr).toBe(false);
    expect(tr.toAccountId).toBe("b");
    const ex = buildTransaction({ ...base, type: "expense", categoryId: "exp-0", toAccountId: "b" }, meta);
    expect("toAccountId" in ex).toBe(false);
  });
});

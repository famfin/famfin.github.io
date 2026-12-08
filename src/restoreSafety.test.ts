import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Dexie from "dexie";
import { db, seedDatabase } from "./db";
import { exportBackup, getSnapshotInfo, importBackup, restoreSnapshot } from "./backup";
import { getPeriodStartDay, setPeriodStartDay } from "./dateUtils";

let captured: Blob | undefined;
const exportText = async () => { await exportBackup(); return captured!.text(); };
const asFile = (text: string) => new File([text], "b.json");

async function addTx(id: string, amount = 1000) {
  const cat = (await db.categories.toArray()).find(c => c.type === "expense")!;
  const acct = (await db.accounts.toArray())[0];
  const now = new Date();
  await db.transactions.add({ id, date: now, type: "expense", amount, accountId: acct.id, categoryId: cat.id, description: id, createdAt: now, updatedAt: now });
}

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  captured = undefined;
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); setPeriodStartDay(1); });

describe("pengaturan periode ikut backup", () => {
  it("export membawa tanggal mulai periode; restore memasangnya kembali", async () => {
    setPeriodStartDay(25);
    const text = await exportText();
    expect(JSON.parse(text).settings).toEqual({ periodStartDay: 25 });
    setPeriodStartDay(1);
    await importBackup(asFile(text));
    expect(getPeriodStartDay()).toBe(25);
    expect(localStorage.getItem("famfin_period_start_day")).toBe("25");
  });

  it("backup lama (tanpa settings) tidak mengubah pengaturan periode yang sedang dipakai", async () => {
    const old = JSON.parse(await exportText());
    delete old.settings;
    setPeriodStartDay(10);
    await importBackup(asFile(JSON.stringify(old)));
    expect(getPeriodStartDay()).toBe(10);
  });

  it("settings yang tidak valid menolak seluruh file (tidak ada setengah restore)", async () => {
    const bad = JSON.parse(await exportText());
    bad.settings = { periodStartDay: 40 };
    await addTx("keep");
    await expect(importBackup(asFile(JSON.stringify(bad)))).rejects.toThrow(/tidak valid/);
    expect(await db.transactions.get("keep")).toBeDefined();
    expect(await getSnapshotInfo()).toBeNull();
  });
});

describe("salinan otomatis sebelum restore", () => {
  it("belum ada salinan sebelum restore pertama", async () => {
    expect(await getSnapshotInfo()).toBeNull();
    await expect(restoreSnapshot()).rejects.toThrow(/Belum ada salinan/);
  });

  it("restore menyimpan data SEBELUMNYA; file rusak tidak membuat salinan dan data tetap utuh", async () => {
    const empty = await exportText(); // backup tanpa transaksi
    await addTx("t1"); await addTx("t2");
    await expect(importBackup(asFile("{bukan json"))).rejects.toThrow();
    expect(await getSnapshotInfo()).toBeNull();
    expect(await db.transactions.count()).toBe(2);

    await importBackup(asFile(empty));
    expect(await db.transactions.count()).toBe(0);
    const info = await getSnapshotInfo();
    expect(info?.transactionCount).toBe(2);
    expect(info?.createdAt).toBeInstanceOf(Date);
  });

  it("restoreSnapshot mengembalikan data (dan periode) sebelum restore", async () => {
    setPeriodStartDay(20);
    const other = JSON.parse(await exportText());
    other.settings = { periodStartDay: 5 };
    await addTx("t1");
    await importBackup(asFile(JSON.stringify(other))); // data jadi tanpa t1, periode 5
    expect(await db.transactions.get("t1")).toBeUndefined();
    expect(getPeriodStartDay()).toBe(5);

    await restoreSnapshot();
    expect((await db.transactions.get("t1"))?.description).toBe("t1");
    expect(getPeriodStartDay()).toBe(20);
  });

  it("restoreSnapshot bisa dibalik (saling tukar), dan tanggal di data kembali sebagai Date", async () => {
    const withNone = await exportText();
    await addTx("t1");
    await importBackup(asFile(withNone)); // sekarang kosong, salinan = ada t1
    await restoreSnapshot();              // ada t1, salinan = kosong
    const back = await db.transactions.get("t1");
    expect(back?.date).toBeInstanceOf(Date);
    expect((await getSnapshotInfo())?.transactionCount).toBe(0);
    await restoreSnapshot();              // kosong lagi, salinan = ada t1
    expect(await db.transactions.count()).toBe(0);
    expect((await getSnapshotInfo())?.transactionCount).toBe(1);
  });

  it("salinan tidak ikut ke file backup", async () => {
    const empty = await exportText();
    await importBackup(asFile(empty));
    const parsed = JSON.parse(await exportText());
    expect(Object.keys(parsed.data)).not.toContain("snapshots");
    expect(JSON.stringify(parsed)).not.toContain("transactionCount");
  });

  it("hanya satu salinan: restore berikutnya menimpa yang lama", async () => {
    const empty = await exportText();
    await addTx("a");
    await importBackup(asFile(empty));
    expect((await getSnapshotInfo())?.transactionCount).toBe(1);
    await importBackup(asFile(empty));
    expect((await getSnapshotInfo())?.transactionCount).toBe(0);
    expect(await db.snapshots.count()).toBe(1);
  });
});

describe("migrasi database v5 -> v6", () => {
  it("data v5 utuh; tabel salinan baru kosong dan bisa dipakai", async () => {
    await db.delete();
    const legacy = new Dexie("family_finance_db");
    legacy.version(1).stores({ accounts: "id, name, type, isActive", categories: "id, name, type, isActive", transactions: "id, date, type, accountId, toAccountId, categoryId, [accountId+date]" });
    legacy.version(2).stores({ budgetItems: "id, month, &[month+categoryId]" });
    legacy.version(3).stores({ recurringRules: "id, nextDueDate, isActive" });
    legacy.version(4).stores({ savingsGoals: "id, accountId, status" });
    legacy.version(5).stores({ debts: "id, direction, dueDate", debtPayments: "id, debtId, date" });
    await legacy.open();
    await legacy.table("accounts").add({ id: "a", name: "a", type: "bank", initialBalance: 55, isActive: true, createdAt: new Date() });
    legacy.close();
    await db.open();
    expect((await db.accounts.get("a"))!.initialBalance).toBe(55);
    expect(await getSnapshotInfo()).toBeNull();
    await db.snapshots.put({ id: "last", createdAt: new Date(), json: "{}", transactionCount: 0 });
    expect(await db.snapshots.count()).toBe(1);
  });
});

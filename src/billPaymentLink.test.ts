import { beforeEach, describe, expect, it, vi } from "vitest";
import { db, seedDatabase, type RecurringRule, type Transaction } from "./db";
import { canRewindSchedule } from "./recurringRules";
import { deleteBillPayment, payBill, restoreBillPayment, skipBill } from "./recurringActions";
import { buildTransaction } from "./transactionRules";
import { exportBackup, importBackup } from "./backup";
import { parseBackup } from "./backupSchema";

const parsed = (day: number, month = 10, amount = 100_000) => ({
  type: "expense" as const, date: new Date(2026, month, day, 12), amount, accountId: "cash", categoryId: "exp-1", description: "Listrik"
});
const mkRule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1", name: "Listrik", type: "expense", amount: 100_000, accountId: "cash", categoryId: "exp-1",
  frequency: "monthly", anchorDate: "2026-11-05", nextDueDate: "2026-11-05", isActive: true, createdAt: new Date(), updatedAt: new Date(), ...over
} as RecurringRule);

let paid: string[];
beforeEach(async () => {
  localStorage.clear();
  await db.delete(); await db.open(); await seedDatabase();
  await db.recurringRules.add(mkRule());
  paid = [];
});

async function pay(day: number, month = 10) {
  const res = await payBill("r1", parsed(day, month), new Date());
  paid.push(res.txId);
  return res;
}
const rule = () => db.recurringRules.get("r1") as Promise<RecurringRule>;

describe("payBill menautkan transaksi ke tagihan", () => {
  it("menyimpan id tagihan, jatuh tempo yang dilunasi, dan 'terakhir dibayar' sebelumnya", async () => {
    await db.recurringRules.update("r1", { lastPaidAt: "2026-10-04" });
    const res = await pay(6);
    const tx = (await db.transactions.get(res.txId))!;
    expect(tx.recurringId).toBe("r1");
    expect(tx.recurringDue).toBe("2026-11-05");
    expect(tx.recurringPrevPaidAt).toBe("2026-10-04");
    expect((await rule()).nextDueDate).toBe("2026-12-05");
    expect((await rule()).lastPaidAt).toBe("2026-11-06");
  });
  it("pembayaran pertama: tidak ada recurringPrevPaidAt", async () => {
    const tx = (await db.transactions.get((await pay(5)).txId))!;
    expect("recurringPrevPaidAt" in tx).toBe(false);
  });
});

describe("canRewindSchedule", () => {
  const tx = { recurringId: "r1", recurringDue: "2026-11-05" };
  it("bisa kalau jadwal tepat satu langkah setelah jatuh tempo yang dilunasi", () => {
    expect(canRewindSchedule(mkRule({ nextDueDate: "2026-12-05" }), tx)).toBe(true);
  });
  it("tidak bisa: jadwal sudah maju lebih jauh (ada pembayaran/lewati sesudahnya)", () => {
    expect(canRewindSchedule(mkRule({ nextDueDate: "2027-01-05" }), tx)).toBe(false);
  });
  it("tidak bisa: jadwal belum maju (mis. sudah dimundurkan)", () => {
    expect(canRewindSchedule(mkRule({ nextDueDate: "2026-11-05" }), tx)).toBe(false);
  });
  it("tidak bisa: tagihan tidak ada, id beda, atau transaksi tanpa tautan", () => {
    expect(canRewindSchedule(undefined, tx)).toBe(false);
    expect(canRewindSchedule(mkRule({ id: "lain", nextDueDate: "2026-12-05" }), tx)).toBe(false);
    expect(canRewindSchedule(mkRule({ nextDueDate: "2026-12-05" }), {})).toBe(false);
    expect(canRewindSchedule(mkRule({ nextDueDate: "2026-12-05" }), { recurringId: "r1" })).toBe(false);
  });
  it("tidak bisa: jadwal diubah ke frekuensi lain sehingga langkah berikutnya tidak lagi cocok", () => {
    expect(canRewindSchedule(mkRule({ frequency: "weekly", nextDueDate: "2026-12-05" }), tx)).toBe(false);
  });
});

describe("deleteBillPayment", () => {
  it("dengan mundur: transaksi ke sampah, jadwal kembali ke jatuh tempo yang dilunasi, 'terakhir dibayar' kembali ke nilai sebelumnya", async () => {
    await db.recurringRules.update("r1", { lastPaidAt: "2026-10-04" });
    const { txId } = await pay(6);
    const res = await deleteBillPayment(txId, true);
    expect(res).toEqual({ rewound: true, ruleName: "Listrik", nextDueDate: "2026-11-05" });
    expect((await db.transactions.get(txId))!.deletedAt).toBeInstanceOf(Date);
    const r = await rule();
    expect(r.nextDueDate).toBe("2026-11-05");
    expect(r.lastPaidAt).toBe("2026-10-04");
  });
  it("pembayaran pertama dihapus + mundur: 'Belum pernah dibayar' (lastPaidAt hilang)", async () => {
    const { txId } = await pay(5);
    await deleteBillPayment(txId, true);
    expect("lastPaidAt" in (await rule()) && (await rule()).lastPaidAt !== undefined).toBe(false);
  });
  it("masih ada pembayaran tertaut lain: 'terakhir dibayar' = yang terbaru dari sisanya", async () => {
    await pay(5, 10);                       // jatuh tempo 5 Nov, dibayar 5 Nov
    const second = await pay(4, 11);        // jatuh tempo 5 Des, dibayar 4 Des
    await deleteBillPayment(second.txId, true);
    const r = await rule();
    expect(r.nextDueDate).toBe("2026-12-05");
    expect(r.lastPaidAt).toBe("2026-11-05");
  });
  it("tanpa mundur ('hapus saja'): jadwal tidak berubah", async () => {
    const { txId } = await pay(5);
    const res = await deleteBillPayment(txId, false);
    expect(res.rewound).toBe(false);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
    expect((await db.transactions.get(txId))!.deletedAt).toBeDefined();
  });
  it("jadwal sudah berjalan lebih jauh sejak dialog dibuka: tetap dihapus tapi jadwal TIDAK dimundurkan", async () => {
    const first = await pay(5, 10);
    await pay(5, 11);                       // pembayaran kedua memajukan jadwal ke 5 Jan
    const res = await deleteBillPayment(first.txId, true);
    expect(res.rewound).toBe(false);
    expect((await rule()).nextDueDate).toBe("2027-01-05");
    expect((await db.transactions.get(first.txId))!.deletedAt).toBeDefined();
  });
  it("tagihan sudah dihapus: transaksi tetap dipindah ke sampah tanpa error", async () => {
    const { txId } = await pay(5);
    await db.recurringRules.delete("r1");
    expect((await deleteBillPayment(txId, true)).rewound).toBe(false);
    expect((await db.transactions.get(txId))!.deletedAt).toBeDefined();
  });
  it("transaksi tidak ada / sudah di sampah: melempar error dan tidak mengubah apa pun", async () => {
    await expect(deleteBillPayment("nope", true)).rejects.toThrow(/sudah tidak ada/);
    const { txId } = await pay(5);
    await deleteBillPayment(txId, false);
    await expect(deleteBillPayment(txId, true)).rejects.toThrow(/sudah tidak ada/);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
  });
  it("pembayaran lama tanpa tautan (dari sebelum fitur ini) tidak menyentuh jadwal", async () => {
    await db.transactions.add({ id: "legacy", date: new Date(2026, 10, 5, 12), type: "expense", amount: 1, accountId: "cash", categoryId: "exp-1", description: "x", createdAt: new Date(), updatedAt: new Date() });
    await db.recurringRules.update("r1", { nextDueDate: "2026-12-05" });
    expect((await deleteBillPayment("legacy", true)).rewound).toBe(false);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
  });
});

describe("restoreBillPayment", () => {
  it("hapus+mundur lalu pulihkan: jadwal dimajukan lagi, kembali persis ke keadaan semula", async () => {
    await db.recurringRules.update("r1", { lastPaidAt: "2026-10-04" });
    const { txId } = await pay(6);
    const before = await rule();
    await deleteBillPayment(txId, true);
    const res = await restoreBillPayment(txId);
    expect(res).toEqual({ found: true, readvanced: true, ruleName: "Listrik", nextDueDate: "2026-12-05" });
    const after = await rule();
    expect(after.nextDueDate).toBe(before.nextDueDate);
    expect(after.lastPaidAt).toBe(before.lastPaidAt);
    expect((await db.transactions.get(txId))!.deletedAt).toBeUndefined();
  });
  it("hapus saja lalu pulihkan: jadwal tidak disentuh", async () => {
    const { txId } = await pay(5);
    await deleteBillPayment(txId, false);
    const res = await restoreBillPayment(txId);
    expect(res.readvanced).toBe(false);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
  });
  it("sesudah mundur, bayar lagi, lalu pulihkan yang lama: jadwal tidak dimajukan dua kali", async () => {
    const first = await pay(5);
    await deleteBillPayment(first.txId, true);
    await pay(6);                           // bayar ulang jatuh tempo 5 Nov -> jadwal 5 Des
    const res = await restoreBillPayment(first.txId);
    expect(res.readvanced).toBe(false);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
  });
  it("transaksi biasa atau tidak ada: tidak menyentuh tagihan apa pun", async () => {
    await db.transactions.add({ id: "plain", date: new Date(), type: "expense", amount: 1, accountId: "cash", categoryId: "exp-1", description: "x", createdAt: new Date(), updatedAt: new Date(), deletedAt: new Date() });
    expect(await restoreBillPayment("plain")).toEqual({ found: true, readvanced: false });
    expect((await db.transactions.get("plain"))!.deletedAt).toBeUndefined();
    expect(await restoreBillPayment("nope")).toEqual({ found: false, readvanced: false });
  });
  it("setelah dilewati (skip) jadwal sudah di tempat lain: tidak dimajukan", async () => {
    const { txId } = await pay(5);
    await deleteBillPayment(txId, true);    // jadwal kembali 5 Nov
    await skipBill("r1");                   // dilewati -> 5 Des
    expect((await restoreBillPayment(txId)).readvanced).toBe(false);
    expect((await rule()).nextDueDate).toBe("2026-12-05");
  });
});

describe("tautan bertahan saat edit dan backup", () => {
  it("buildTransaction membawa tautan saat diberi, dan tidak membuatnya dari kekosongan", () => {
    const meta = { id: "t", createdAt: new Date(), updatedAt: new Date() };
    const linked = buildTransaction(parsed(5), { ...meta, recurringId: "r1", recurringDue: "2026-11-05", recurringPrevPaidAt: "2026-10-04" });
    expect([linked.recurringId, linked.recurringDue, linked.recurringPrevPaidAt]).toEqual(["r1", "2026-11-05", "2026-10-04"]);
    const plain = buildTransaction(parsed(5), meta);
    expect(Object.keys(plain)).not.toContain("recurringId");
    const orphan = buildTransaction(parsed(5), { ...meta, recurringDue: "2026-11-05" });
    expect(Object.keys(orphan)).not.toContain("recurringDue");
  });

  it("export lalu restore mempertahankan tautan; backup lama tanpa field itu tetap valid", async () => {
    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await db.recurringRules.update("r1", { lastPaidAt: "2026-10-04" });
    const { txId } = await pay(6);
    await exportBackup();
    const text = await captured!.text();
    await db.transactions.clear();
    await importBackup(new File([text], "b.json"));
    const tx = (await db.transactions.get(txId)) as Transaction;
    expect([tx.recurringId, tx.recurringDue, tx.recurringPrevPaidAt]).toEqual(["r1", "2026-11-05", "2026-10-04"]);

    const old = JSON.parse(text);
    for (const t of old.data.transactions) { delete t.recurringId; delete t.recurringDue; delete t.recurringPrevPaidAt; }
    expect(() => parseBackup(JSON.stringify(old))).not.toThrow();
  });

  it("backup dengan tanggal jatuh tempo tertaut yang mustahil ditolak", async () => {
    let captured: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await pay(5);
    await exportBackup();
    const bad = JSON.parse(await captured!.text());
    bad.data.transactions[0].recurringDue = "2026-02-31";
    expect(() => parseBackup(JSON.stringify(bad))).toThrow();
  });
});

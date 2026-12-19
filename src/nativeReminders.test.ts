import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Debt, DebtPayment, RecurringRule } from "./db";

// Meniru proxy plugin Capacitor asli: melempar kalau dicek `.then` (terjadi bila proxy dikembalikan lewat Promise).
const guard = <T extends object>(o: T): T => new Proxy(o, { get(t, p) { if (p === "then") throw new Error('"Plugin.then()" is not implemented on android'); return (t as Record<PropertyKey, unknown>)[p]; } });

const calls: string[] = [];
let pending: Array<{ id: number }> = [];
let permission = "granted";
const getPending = vi.fn(async () => { calls.push("getPending"); await Promise.resolve(); return { notifications: pending }; });
const cancel = vi.fn(async () => { calls.push("cancel"); pending = []; });
const schedule = vi.fn(async (o: { notifications: Array<{ id: number }> }) => { calls.push("schedule"); pending = o.notifications.map(n => ({ id: n.id })); return {}; });
const checkPermissions = vi.fn(async () => ({ display: permission }));
const requestPermissions = vi.fn(async () => ({ display: permission }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: guard({ getPending, cancel, schedule, checkPermissions, requestPermissions })
}));

import { checkNativeNotificationPermission, replaceNativeReminders, requestNativeNotificationPermission } from "./nativeBridge";
import {
  buildNativeSchedule, getNotificationPermission, MAX_NATIVE_REMINDERS, refreshNotificationPermission, requestReminderPermission,
  syncNativeReminders
} from "./reminders";

const setAndroid = () => { (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "android" }; };

beforeEach(() => {
  calls.length = 0; pending = []; permission = "granted";
  vi.clearAllMocks();
});
afterEach(() => { delete (window as unknown as { Capacitor?: unknown }).Capacitor; });

const rule = (o: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1", name: "Listrik", amount: 123_456, categoryId: "exp-4", accountId: "bank", frequency: "monthly",
  anchorDate: "2026-11-20", nextDueDate: "2026-11-20", isActive: true, ...o
});
const debt = (o: Partial<Debt> = {}): Debt => ({
  id: "d1", direction: "owe", person: "Ani", principal: 500_000, startDate: "2026-11-01", dueDate: "2026-11-20",
  note: "", createdAt: new Date(2026, 10, 1), ...o
});
const OK = { level: "ok", days: 1 } as const;
// 15 Nov 2026 pukul 12.00 (sudah lewat jam 09.00 hari ini)
const NOW = new Date(2026, 10, 15, 12, 0, 0);
const TODAY = "2026-11-15";
const at = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${d.getMinutes()}`;

describe("buildNativeSchedule", () => {
  it("tagihan mendatang mendapat pengingat H-1 dan hari-H jam 09.00, tanpa nominal", () => {
    const s = buildNativeSchedule([rule()], [], [], OK, TODAY, NOW);
    expect(s.map(r => [at(r.at), r.title, r.body])).toEqual([
      ["2026-11-19 9:0", "Tagihan jatuh tempo besok", "Listrik"],
      ["2026-11-20 9:0", "Tagihan jatuh tempo hari ini", "Listrik"]
    ]);
    expect(JSON.stringify(s)).not.toMatch(/123/);
    expect(s.map(r => r.id)).toEqual([1001, 1002]);
  });

  it("jatuh tempo hari ini setelah jam 09.00 tidak menjadwalkan waktu yang sudah lewat; sebelum jam 09.00 masih terjadwal", () => {
    const due = rule({ nextDueDate: TODAY });
    expect(buildNativeSchedule([due], [], [], OK, TODAY, NOW)).toEqual([]);
    const morning = buildNativeSchedule([due], [], [], OK, TODAY, new Date(2026, 10, 15, 7, 0));
    expect(morning.map(r => [at(r.at), r.title])).toEqual([["2026-11-15 9:0", "Tagihan jatuh tempo hari ini"]]);
  });

  it("tagihan terlambat diingatkan harian maksimal 3 kali ke depan", () => {
    const s = buildNativeSchedule([rule({ nextDueDate: "2026-11-10" })], [], [], OK, TODAY, NOW);
    expect(s.map(r => [at(r.at), r.title])).toEqual([
      ["2026-11-16 9:0", "Tagihan terlambat"], ["2026-11-17 9:0", "Tagihan terlambat"], ["2026-11-18 9:0", "Tagihan terlambat"]
    ]);
  });

  it("melewati tagihan nonaktif, hutang tanpa tanggal, dan hutang lunas; membedakan hutang vs piutang", () => {
    const paid: DebtPayment = { id: "p1", debtId: "d3", amount: 500_000, date: "2026-11-10", note: "", createdAt: NOW } as DebtPayment;
    const s = buildNativeSchedule(
      [rule({ isActive: false })],
      [debt({ id: "d1", dueDate: undefined }), debt({ id: "d2", direction: "lent", person: "Budi" }), debt({ id: "d3", person: "Lunas" })],
      [paid], OK, TODAY, NOW
    );
    expect(s.map(r => [r.title, r.body])).toEqual([
      ["Piutang jatuh tempo besok", "Dari Budi"], ["Piutang jatuh tempo hari ini", "Dari Budi"]
    ]);
  });

  it("backup basi memicu satu pengingat di jam 09.00 berikutnya", () => {
    const s = buildNativeSchedule([], [], [], { level: "never", days: null }, TODAY, NOW);
    expect(s.map(r => [at(r.at), r.body])).toEqual([["2026-11-16 9:0", "Data belum pernah di-backup."]]);
    const early = buildNativeSchedule([], [], [], { level: "stale", days: 10 }, TODAY, new Date(2026, 10, 15, 6, 0));
    expect(at(early[0].at)).toBe("2026-11-15 9:0");
  });

  it("dibatasi MAX_NATIVE_REMINDERS, yang terdekat didahulukan, id berurutan", () => {
    const many = Array.from({ length: 50 }, (_, i) => rule({ id: `r${i}`, name: `Tagihan ${i}`, nextDueDate: i % 2 ? "2026-11-20" : "2026-12-25" }));
    const s = buildNativeSchedule(many, [], [], OK, TODAY, NOW);
    expect(s).toHaveLength(MAX_NATIVE_REMINDERS);
    expect(s[0].id).toBe(1001);
    expect(s[s.length - 1].id).toBe(1000 + MAX_NATIVE_REMINDERS);
    expect(s.every((r, i) => i === 0 || s[i - 1].at.getTime() <= r.at.getTime())).toBe(true);
    expect(s.slice(0, 50).every(r => r.at.getMonth() === 10)).toBe(true);
  });
});

describe("replaceNativeReminders (plugin dimuat lewat import, bukan window.Capacitor.Plugins)", () => {
  const item = (id: number) => ({ id, title: "T", body: "B", at: new Date(2030, 0, 1, 9) });

  it("membatalkan jadwal lama lalu menjadwalkan yang baru dengan alarm tidak-exact", async () => {
    setAndroid();
    pending = [{ id: 7 }, { id: 8 }];
    expect(await replaceNativeReminders([item(1001)])).toBe(true);
    expect(calls).toEqual(["getPending", "cancel", "schedule"]);
    expect(cancel).toHaveBeenCalledWith({ notifications: [{ id: 7 }, { id: 8 }] });
    const sent = schedule.mock.calls[0][0].notifications[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ id: 1001, isExactNotification: false, smallIcon: "ic_stat_famfin", schedule: { allowWhileIdle: true } });
  });

  it("daftar kosong hanya membatalkan", async () => {
    setAndroid();
    pending = [{ id: 1 }];
    expect(await replaceNativeReminders([])).toBe(true);
    expect(calls).toEqual(["getPending", "cancel"]);
  });

  it("tanpa izin tidak menjadwalkan (dan tidak memunculkan dialog izin)", async () => {
    setAndroid();
    permission = "denied";
    expect(await replaceNativeReminders([item(1001)])).toBe(false);
    expect(schedule).not.toHaveBeenCalled();
    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it("di luar Android native tidak melakukan apa pun", async () => {
    expect(await replaceNativeReminders([item(1001)])).toBe(false);
    expect(getPending).not.toHaveBeenCalled();
  });

  it("dua sinkronisasi beruntun diserialkan, hasil akhir hanya jadwal terakhir (tanpa duplikat)", async () => {
    setAndroid();
    const a = replaceNativeReminders([item(1001), item(1002)]);
    const b = replaceNativeReminders([item(2001)]);
    await Promise.all([a, b]);
    expect(calls).toEqual(["getPending", "schedule", "getPending", "cancel", "schedule"]);
    expect(pending).toEqual([{ id: 2001 }]);
  });

  it("gagal dari plugin dikembalikan sebagai false, tidak melempar", async () => {
    setAndroid();
    schedule.mockRejectedValueOnce(new Error("boom"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await replaceNativeReminders([item(1001)])).toBe(false);
    err.mockRestore();
  });
});

describe("izin & sinkronisasi lewat reminders.ts di Android", () => {
  it("memetakan status izin plugin dan memakainya, bukan Web Notification", async () => {
    setAndroid();
    expect(getNotificationPermission()).toBe("default");
    permission = "prompt";
    expect(await checkNativeNotificationPermission()).toBe("default");
    expect(await refreshNotificationPermission()).toBe("default");
    permission = "granted";
    expect(await requestReminderPermission()).toBe("granted");
    expect(await requestNativeNotificationPermission()).toBe("granted");
    permission = "denied";
    expect(await refreshNotificationPermission()).toBe("denied");
  });

  it("syncNativeReminders: dimatikan membatalkan semuanya, dinyalakan menjadwalkan sesuai data", async () => {
    setAndroid();
    expect(await syncNativeReminders(true, [rule()], [], [], OK, TODAY, NOW)).toBe(true);
    expect(pending.map(p => p.id)).toEqual([1001, 1002]);
    expect(await syncNativeReminders(false, [rule()], [], [], OK, TODAY, NOW)).toBe(true);
    expect(pending).toEqual([]);
  });
});

import type { Debt, DebtPayment, RecurringRule } from "./db";
import { debtProgress, paymentsByDebt } from "./debtRules";
import { parseDateKey, upcomingBills } from "./recurringRules";
import type { BackupStatus } from "./storage";
import {
  checkNativeNotificationPermission, isNativeAndroid, replaceNativeReminders, requestNativeNotificationPermission,
  type NativeReminder
} from "./nativeBridge";

export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

/** Sinkron, untuk state awal. Di Android native statusnya baru diketahui lewat `refreshNotificationPermission()`. */
export function getNotificationPermission(): NotificationPermissionState {
  if (isNativeAndroid()) return "default";
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

/** Status izin sebenarnya: lewat plugin di Android native, lewat Web Notification di browser. */
export async function refreshNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativeAndroid()) return checkNativeNotificationPermission();
  return getNotificationPermission();
}

export async function requestReminderPermission(): Promise<NotificationPermissionState> {
  if (isNativeAndroid()) return requestNativeNotificationPermission();
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  if (Notification.permission === "granted") return "granted";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface ReminderDigest {
  urgentBills: number;
  urgentDebts: number;
  backupNeedsAttention: boolean;
  title: string;
  body: string;
}

/** Ringkas hal yang paling mendesak (tagihan jatuh tempo hari ini/terlambat, hutang jatuh tempo, dan backup basi). */
export function buildReminderDigest(
  rules: RecurringRule[],
  debts: Debt[],
  debtPayments: DebtPayment[],
  bStatus: BackupStatus,
  todayKey: string
): ReminderDigest | null {
  const urgentBills = upcomingBills(rules, todayKey).filter(b => b.status.state === "overdue" || b.status.state === "today").length;
  const byDebt = paymentsByDebt(debtPayments);
  let urgentDebts = 0;
  for (const d of debts) {
    const pr = debtProgress(d, byDebt.get(d.id) ?? [], todayKey);
    if (!pr.settled && pr.due && (pr.due.state === "overdue" || pr.due.state === "today")) {
      urgentDebts++;
    }
  }
  const backupNeedsAttention = bStatus.level !== "ok";
  if (urgentBills === 0 && urgentDebts === 0 && !backupNeedsAttention) return null;

  const parts: string[] = [];
  if (urgentBills > 0) parts.push(`${urgentBills} tagihan jatuh tempo/terlambat`);
  if (urgentDebts > 0) parts.push(`${urgentDebts} hutang/piutang jatuh tempo`);
  if (backupNeedsAttention) parts.push(bStatus.level === "never" ? "data belum pernah di-backup" : `backup ${bStatus.days} hari lalu`);

  return {
    urgentBills,
    urgentDebts,
    backupNeedsAttention,
    title: "Pengingat FamFin",
    body: parts.join(" · ")
  };
}

let notifiedForDay = "";

/** Tampilkan notifikasi lokal browser sekali per hari per sesi bila pengguna mengaktifkan pengingat (hanya web/PWA). */
export function notifyDigestOnce(digest: ReminderDigest | null, todayKey: string, enabled: boolean): boolean {
  if (!enabled || !digest || notifiedForDay === todayKey) return false;
  // Di Android native pengingat dijadwalkan lewat `syncNativeReminders`, bukan notifikasi sekali per sesi.
  if (isNativeAndroid()) return false;
  if (getNotificationPermission() !== "granted") return false;
  try {
    new Notification(digest.title, { body: digest.body, tag: `famfin-digest-${todayKey}` });
    notifiedForDay = todayKey;
    return true;
  } catch {
    return false;
  }
}

// ---------- Jadwal notifikasi Android ----------

/** Jam lokal notifikasi tagihan/hutang. */
export const REMINDER_HOUR = 9;
/** Batas jumlah alarm terjadwal (Android membatasi alarm per aplikasi); yang terdekat didahulukan. */
export const MAX_NATIVE_REMINDERS = 60;
const OVERDUE_REPEAT_DAYS = 3;
const FIRST_ID = 1001;

/** Jam REMINDER_HOUR waktu setempat pada `dateKey` + `offsetDays` hari. */
function at9(dateKey: string, offsetDays: number): Date {
  const d = parseDateKey(dateKey);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offsetDays, REMINDER_HOUR, 0, 0, 0);
}

/**
 * Susun jadwal notifikasi: tiap tagihan aktif dan hutang/piutang belum lunas berjatuh tempo mendapat pengingat H-1 dan hari-H
 * (jam 09.00). Yang sudah terlambat diingatkan harian maksimal 3 hari ke depan agar tidak mengganggu.
 * Nominal sengaja tidak ditampilkan: notifikasi terlihat di layar kunci dan app punya mode sembunyikan saldo.
 */
export function buildNativeSchedule(
  rules: RecurringRule[],
  debts: Debt[],
  debtPayments: DebtPayment[],
  bStatus: BackupStatus,
  todayKey: string,
  now: Date
): NativeReminder[] {
  const out: Array<Omit<NativeReminder, "id">> = [];
  const push = (at: Date, title: string, body: string): boolean => {
    if (at.getTime() <= now.getTime() + 60_000) return false;
    out.push({ at, title, body });
    return true;
  };

  const addDue = (dueKey: string, noun: string, body: string) => {
    if (dueKey >= todayKey) {
      push(at9(dueKey, -1), `${noun} jatuh tempo besok`, body);
      push(at9(dueKey, 0), `${noun} jatuh tempo hari ini`, body);
      return;
    }
    let sent = 0;
    for (let i = 0; i < OVERDUE_REPEAT_DAYS + 1 && sent < OVERDUE_REPEAT_DAYS; i++) {
      if (push(at9(todayKey, i), `${noun} terlambat`, body)) sent++;
    }
  };

  for (const r of rules) {
    if (r.isActive) addDue(r.nextDueDate, "Tagihan", r.name);
  }
  const byDebt = paymentsByDebt(debtPayments);
  for (const d of debts) {
    if (!d.dueDate) continue;
    if (debtProgress(d, byDebt.get(d.id) ?? [], todayKey).settled) continue;
    addDue(d.dueDate, d.direction === "owe" ? "Hutang" : "Piutang", d.direction === "owe" ? `Ke ${d.person}` : `Dari ${d.person}`);
  }

  if (bStatus.level !== "ok") {
    const next = at9(todayKey, 0).getTime() > now.getTime() + 60_000 ? at9(todayKey, 0) : at9(todayKey, 1);
    push(next, "Pengingat FamFin", bStatus.level === "never" ? "Data belum pernah di-backup." : "Sudah lama belum backup. Buka Pengaturan > Backup.");
  }

  return out
    .sort((a, b) => a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title, "id") || a.body.localeCompare(b.body, "id"))
    .slice(0, MAX_NATIVE_REMINDERS)
    .map((r, i) => ({ id: FIRST_ID + i, ...r }));
}

/** Terapkan jadwal ke Android (`enabled=false` membatalkan semua). Aman dipanggil berulang; no-op di luar Android. */
export function syncNativeReminders(
  enabled: boolean,
  rules: RecurringRule[],
  debts: Debt[],
  debtPayments: DebtPayment[],
  bStatus: BackupStatus,
  todayKey: string,
  now: Date = new Date()
): Promise<boolean> {
  return replaceNativeReminders(enabled ? buildNativeSchedule(rules, debts, debtPayments, bStatus, todayKey, now) : []);
}

export function resetReminderSessionForTest(): void {
  notifiedForDay = "";
}

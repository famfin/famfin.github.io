import type { Debt, DebtPayment, RecurringRule } from "./db";
import { debtProgress, paymentsByDebt } from "./debtRules";
import { upcomingBills } from "./recurringRules";
import type { BackupStatus } from "./storage";
import { isNativeAndroid, scheduleNativeReminder } from "./nativeBridge";

export type NotificationPermissionState = "granted" | "denied" | "default" | "unsupported";

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

export async function requestReminderPermission(): Promise<NotificationPermissionState> {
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

/** Tampilkan notifikasi lokal browser (atau Android jika plugin tersedia) sekali per hari per sesi bila pengguna mengaktifkan pengingat. */
export function notifyDigestOnce(digest: ReminderDigest | null, todayKey: string, enabled: boolean): boolean {
  if (!enabled || !digest || notifiedForDay === todayKey) return false;
  if (isNativeAndroid()) {
    notifiedForDay = todayKey;
    void scheduleNativeReminder(digest.title, digest.body);
    return true;
  }
  if (getNotificationPermission() !== "granted") return false;
  try {
    new Notification(digest.title, { body: digest.body, tag: `famfin-digest-${todayKey}` });
    notifiedForDay = todayKey;
    return true;
  } catch {
    return false;
  }
}

export function resetReminderSessionForTest(): void {
  notifiedForDay = "";
}

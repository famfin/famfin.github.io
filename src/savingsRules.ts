import { differenceInCalendarMonths } from "date-fns";
import type { Account, SavingsGoal } from "./db";
import { isDateKey, parseDateKey } from "./recurringRules";

/** Nilai khusus pada pilihan rekening: buat rekening baru untuk target ini. */
export const NEW_ACCOUNT = "__new__";

export interface GoalProgress {
  /** saldo rekening, minimal 0 (saldo negatif dianggap belum ada tabungan) */
  saved: number;
  /** persen terkumpul, dibulatkan; bisa > 100 kalau melebihi target */
  percent: number;
  remaining: number;
  reached: boolean;
  /** bulan kalender sampai tanggal target, minimal 1; null kalau tidak ada target tanggal / sudah tercapai / sudah lewat */
  monthsLeft: number | null;
  /** perkiraan setoran per bulan agar tercapai tepat waktu (dibulatkan ke atas) */
  perMonth: number | null;
  /** tanggal target sudah lewat padahal belum tercapai */
  overdue: boolean;
}

/**
 * Progres = saldo rekening yang terhubung. Uangnya sudah ada di saldo rekening, jadi tidak pernah
 * dihitung dua kali (tidak ada "jumlah terkumpul" terpisah yang diisi manual).
 */
export function goalProgress(goal: Pick<SavingsGoal, "targetAmount" | "targetDate">, balance: number, today: string): GoalProgress {
  const saved = Math.max(0, balance);
  const remaining = Math.max(0, goal.targetAmount - saved);
  const reached = saved >= goal.targetAmount;
  let monthsLeft: number | null = null;
  let perMonth: number | null = null;
  let overdue = false;
  if (goal.targetDate && !reached) {
    if (goal.targetDate < today) overdue = true;
    else {
      monthsLeft = Math.max(1, differenceInCalendarMonths(parseDateKey(goal.targetDate), parseDateKey(today)));
      perMonth = Math.ceil(remaining / monthsLeft);
    }
  }
  return { saved, percent: Math.round((saved / goal.targetAmount) * 100), remaining, reached, monthsLeft, perMonth, overdue };
}

export interface GoalFormValues { name: string; targetAmount: string; accountId: string; targetDate: string }
export interface ParsedGoal { name: string; targetAmount: number; /** NEW_ACCOUNT = buat rekening baru */ accountId: string; targetDate?: string }
export type GoalParseResult = { ok: true; value: ParsedGoal } | { ok: false; error: string };

const fail = (error: string): GoalParseResult => ({ ok: false, error });

/** Rekening aktif yang belum dipakai target aktif lain (kecuali target yang sedang diedit). */
export function freeAccounts(accounts: Account[], goals: SavingsGoal[], editingId?: string): Account[] {
  const used = new Set(goals.filter(g => g.status === "active" && g.id !== editingId).map(g => g.accountId));
  return accounts.filter(a => a.isActive && !used.has(a.id));
}

export function parseGoalInput(v: GoalFormValues, accounts: Account[], goals: SavingsGoal[], today: string, editing?: SavingsGoal): GoalParseResult {
  const name = v.name.trim().replace(/\s+/g, " ");
  if (!name) return fail("Nama target wajib diisi.");
  if (name.length > 40) return fail("Nama target maksimal 40 karakter.");
  if (goals.some(g => g.status === "active" && g.id !== editing?.id && g.name.toLowerCase() === name.toLowerCase())) {
    return fail(`Sudah ada target aktif bernama "${name}".`);
  }

  const raw = v.targetAmount.trim();
  const targetAmount = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(targetAmount) || targetAmount <= 0) return fail("Target harus bilangan bulat rupiah lebih dari 0.");

  if (v.accountId !== NEW_ACCOUNT && !freeAccounts(accounts, goals, editing?.id).some(a => a.id === v.accountId)) {
    return fail("Pilih rekening aktif yang belum dipakai target lain. Satu rekening untuk satu target.");
  }

  let targetDate: string | undefined;
  if (v.targetDate !== "") {
    if (!isDateKey(v.targetDate)) return fail("Tanggal target tidak valid.");
    // Tanggal lampau hanya ditolak untuk target baru atau saat tanggalnya diubah (target lama boleh tetap tersimpan).
    if (v.targetDate < today && v.targetDate !== editing?.targetDate) return fail("Tanggal target sudah lewat.");
    targetDate = v.targetDate;
  }
  return { ok: true, value: { name, targetAmount, accountId: v.accountId, ...(targetDate ? { targetDate } : {}) } };
}

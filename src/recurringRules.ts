import { addDays, addMonths, addYears, differenceInCalendarDays } from "date-fns";
import type { Account, Category, RecurringRule, Transaction } from "./db";
import { dateInputValue } from "./dateUtils";

export type Frequency = RecurringRule["frequency"];
export const FREQUENCIES: Frequency[] = ["weekly", "monthly", "yearly"];
export const FREQUENCY_LABEL: Record<Frequency, string> = { weekly: "Mingguan", monthly: "Bulanan", yearly: "Tahunan" };

// ---------- Tanggal (string yyyy-MM-dd, zona waktu lokal; tanpa jam supaya tidak bergeser) ----------

export function parseDateKey(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Format valid DAN tanggal nyata (2026-02-31 ditolak, bukan digeser ke Maret). */
export function isDateKey(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return dateInputValue(parseDateKey(s)) === s;
}

/**
 * Kemunculan ke-k dihitung dari tanggal awal (anchor), BUKAN dari kemunculan sebelumnya.
 * Contoh: anchor 31 Jan bulanan -> 28 Feb, 31 Mar, 30 Apr ... (tidak "terjebak" di tanggal 28 setelah Februari).
 */
export function occurrence(anchor: string, frequency: Frequency, k: number): string {
  const base = parseDateKey(anchor);
  const d = frequency === "weekly" ? addDays(base, 7 * k) : frequency === "monthly" ? addMonths(base, k) : addYears(base, k);
  return dateInputValue(d);
}

/** Kemunculan paling awal yang SETELAH tanggal `after`. */
export function nextOccurrenceAfter(anchor: string, frequency: Frequency, after: string): string {
  for (let k = 0; k < 20000; k++) {
    const o = occurrence(anchor, frequency, k);
    if (o > after) return o; // string yyyy-MM-dd bisa dibandingkan langsung
  }
  throw new Error("Tidak menemukan jadwal berikutnya.");
}

// ---------- Status jatuh tempo ----------

export type DueState = "overdue" | "today" | "soon" | "later";
export interface DueStatus { state: DueState; /** selisih hari (selalu >= 0) */ days: number }
export const SOON_DAYS = 7;

export function billStatus(due: string, today: string, soonDays: number = SOON_DAYS): DueStatus {
  const diff = differenceInCalendarDays(parseDateKey(due), parseDateKey(today));
  if (diff < 0) return { state: "overdue", days: -diff };
  if (diff === 0) return { state: "today", days: 0 };
  return { state: diff <= soonDays ? "soon" : "later", days: diff };
}

export function describeDue(s: DueStatus): string {
  if (s.state === "overdue") return `Terlambat ${s.days} hari`;
  if (s.state === "today") return "Jatuh tempo hari ini";
  return s.days === 1 ? "Besok" : `${s.days} hari lagi`;
}

export interface UpcomingBill { rule: RecurringRule; status: DueStatus }

/** Tagihan aktif yang terlambat, jatuh tempo hari ini, atau dalam `soonDays` hari; paling mendesak dulu. */
export function upcomingBills(rules: RecurringRule[], today: string, soonDays: number = SOON_DAYS): UpcomingBill[] {
  return rules
    .filter(r => r.isActive)
    .map(rule => ({ rule, status: billStatus(rule.nextDueDate, today, soonDays) }))
    .filter(b => b.status.state !== "later")
    .sort((a, b) => a.rule.nextDueDate.localeCompare(b.rule.nextDueDate) || a.rule.name.localeCompare(b.rule.name, "id"));
}

// ---------- Validasi form ----------

export interface RuleFormValues { name: string; amount: string; categoryId: string; accountId: string; frequency: string; dueDate: string }
export interface ParsedRule { name: string; amount: number; categoryId: string; accountId: string; frequency: Frequency; dueDate: string }
export type RuleParseResult = { ok: true; value: ParsedRule } | { ok: false; error: string };

const fail = (error: string): RuleParseResult => ({ ok: false, error });

export function parseRuleInput(v: RuleFormValues, accounts: Account[], categories: Category[], keepCategoryId?: string): RuleParseResult {
  const name = v.name.trim().replace(/\s+/g, " ");
  if (!name) return fail("Nama tagihan wajib diisi.");
  if (name.length > 40) return fail("Nama tagihan maksimal 40 karakter.");

  const rawAmount = v.amount.trim();
  const amount = Number(rawAmount);
  if (!/^\d+$/.test(rawAmount) || !Number.isSafeInteger(amount) || amount <= 0) return fail("Nominal harus bilangan bulat rupiah lebih dari 0.");

  const category = categories.find(c => c.id === v.categoryId);
  if (!category || category.type !== "expense") return fail("Pilih kategori pengeluaran.");
  if (!category.isActive && category.id !== keepCategoryId) return fail("Kategori ini sudah diarsipkan. Pilih kategori lain.");
  if (!accounts.some(a => a.id === v.accountId && a.isActive)) return fail("Pilih rekening yang aktif.");
  if (!FREQUENCIES.includes(v.frequency as Frequency)) return fail("Frekuensi tidak valid.");
  if (!isDateKey(v.dueDate)) return fail("Tanggal jatuh tempo tidak valid.");

  return { ok: true, value: { name, amount, categoryId: category.id, accountId: v.accountId, frequency: v.frequency as Frequency, dueDate: v.dueDate } };
}

/**
 * Apakah jadwal `rule` boleh dimundurkan karena pembayaran `tx` dihapus. Hanya kalau pembayaran itu yang TERAKHIR
 * memajukan jadwal: jadwal sekarang harus persis kemunculan berikutnya setelah jatuh tempo yang dulu dilunasi.
 * Kalau sudah ada pembayaran/lewati sesudahnya, atau jadwal diubah (tanggal/frekuensi), mundur hanya akan merusak jadwal.
 */
export function canRewindSchedule(rule: RecurringRule | undefined, tx: Pick<Transaction, "recurringId" | "recurringDue">): rule is RecurringRule {
  if (!rule || !tx.recurringId || tx.recurringId !== rule.id || !tx.recurringDue) return false;
  return rule.nextDueDate === nextOccurrenceAfter(rule.anchorDate, rule.frequency, tx.recurringDue);
}

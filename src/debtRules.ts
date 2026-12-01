import type { Debt, DebtPayment } from "./db";
import { formatRupiah } from "./db";
import { billStatus, isDateKey, SOON_DAYS, type DueStatus } from "./recurringRules";

export type DebtDirection = Debt["direction"];
export const DIRECTIONS: DebtDirection[] = ["owe", "lent"];
export const DIRECTION_LABEL: Record<DebtDirection, string> = { owe: "Hutang saya", lent: "Piutang saya" };

export const MAX_PERSON = 40;
export const MAX_NOTE = 100;

export interface DebtProgress {
  paid: number;
  /** pokok - terbayar, minimal 0 */
  remaining: number;
  /** persen terbayar, dibulatkan, 0..100 */
  percent: number;
  settled: boolean;
  /** hanya untuk hutang yang belum lunas dan punya tanggal jatuh tempo */
  due: DueStatus | null;
}

/** Sisa dan status lunas dihitung dari pembayaran, tidak pernah disimpan (jadi tidak bisa selisih). */
export function debtProgress(debt: Pick<Debt, "principal" | "dueDate">, payments: Pick<DebtPayment, "amount">[], today: string): DebtProgress {
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const remaining = Math.max(0, debt.principal - paid);
  const settled = remaining === 0;
  return {
    paid,
    remaining,
    percent: Math.min(100, Math.round((paid / debt.principal) * 100)),
    settled,
    due: !settled && debt.dueDate ? billStatus(debt.dueDate, today) : null
  };
}

export function paymentsByDebt(payments: DebtPayment[]): Map<string, DebtPayment[]> {
  const map = new Map<string, DebtPayment[]>();
  for (const p of payments) {
    const list = map.get(p.debtId);
    if (list) list.push(p);
    else map.set(p.debtId, [p]);
  }
  // terbaru dulu
  for (const list of map.values()) list.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.getTime() - a.createdAt.getTime());
  return map;
}

export interface DebtTotals {
  /** total sisa hutang saya (belum lunas) */
  oweRemaining: number;
  /** total sisa piutang saya (belum lunas) */
  lentRemaining: number;
  /** jumlah catatan belum lunas yang terlambat atau jatuh tempo dalam SOON_DAYS hari */
  attention: number;
  overdue: number;
}

export function debtTotals(debts: Debt[], payments: DebtPayment[], today: string): DebtTotals {
  const by = paymentsByDebt(payments);
  const t: DebtTotals = { oweRemaining: 0, lentRemaining: 0, attention: 0, overdue: 0 };
  for (const d of debts) {
    const pr = debtProgress(d, by.get(d.id) ?? [], today);
    if (pr.settled) continue;
    if (d.direction === "owe") t.oweRemaining += pr.remaining;
    else t.lentRemaining += pr.remaining;
    if (pr.due && pr.due.state !== "later") t.attention++;
    if (pr.due?.state === "overdue") t.overdue++;
  }
  return t;
}

/** Belum lunas: jatuh tempo paling dekat dulu, yang tanpa tanggal di bawah; lalu nama. */
export function sortOpenDebts(debts: Debt[]): Debt[] {
  return [...debts].sort((a, b) =>
    (a.dueDate ?? "9999-99-99").localeCompare(b.dueDate ?? "9999-99-99") || a.person.localeCompare(b.person, "id"));
}

export { SOON_DAYS };

// ---------- Validasi form ----------

export interface DebtFormValues { direction: string; person: string; amount: string; startDate: string; dueDate: string; note: string }
export interface ParsedDebt { direction: DebtDirection; person: string; principal: number; startDate: string; dueDate?: string; note: string }
export type DebtParseResult = { ok: true; value: ParsedDebt } | { ok: false; error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** `alreadyPaid` = total pembayaran yang sudah tercatat (saat mengubah). Pokok tidak boleh lebih kecil dari itu. */
export function parseDebtInput(v: DebtFormValues, alreadyPaid = 0): DebtParseResult {
  if (!DIRECTIONS.includes(v.direction as DebtDirection)) return fail("Pilih jenis: hutang saya atau piutang saya.");

  const person = v.person.trim().replace(/\s+/g, " ");
  if (!person) return fail("Nama orang wajib diisi.");
  if (person.length > MAX_PERSON) return fail(`Nama maksimal ${MAX_PERSON} karakter.`);

  const rawAmount = v.amount.trim();
  const principal = Number(rawAmount);
  if (!/^\d+$/.test(rawAmount) || !Number.isSafeInteger(principal) || principal <= 0) return fail("Nominal harus bilangan bulat rupiah lebih dari 0.");
  if (principal < alreadyPaid) return fail(`Nominal tidak boleh lebih kecil dari yang sudah dibayar (${formatRupiah(alreadyPaid)}).`);

  if (!isDateKey(v.startDate)) return fail("Tanggal mulai tidak valid.");
  let dueDate: string | undefined;
  if (v.dueDate !== "") {
    if (!isDateKey(v.dueDate)) return fail("Tanggal jatuh tempo tidak valid.");
    if (v.dueDate < v.startDate) return fail("Jatuh tempo tidak boleh sebelum tanggal mulai.");
    dueDate = v.dueDate;
  }

  const note = v.note.trim().replace(/\s+/g, " ");
  if (note.length > MAX_NOTE) return fail(`Catatan maksimal ${MAX_NOTE} karakter.`);

  return { ok: true, value: { direction: v.direction as DebtDirection, person, principal, startDate: v.startDate, ...(dueDate ? { dueDate } : {}), note } };
}

export interface PaymentFormValues { amount: string; date: string; note: string }
export interface ParsedPayment { amount: number; date: string; note: string }
export type PaymentParseResult = { ok: true; value: ParsedPayment } | { ok: false; error: string };

export function parsePaymentInput(v: PaymentFormValues, debt: Pick<Debt, "startDate">, remaining: number): PaymentParseResult {
  const rawAmount = v.amount.trim();
  const amount = Number(rawAmount);
  if (!/^\d+$/.test(rawAmount) || !Number.isSafeInteger(amount) || amount <= 0) return fail("Nominal harus bilangan bulat rupiah lebih dari 0.");
  if (amount > remaining) return fail(`Nominal melebihi sisa (${formatRupiah(remaining)}).`);
  if (!isDateKey(v.date)) return fail("Tanggal tidak valid.");
  if (v.date < debt.startDate) return fail("Tanggal pembayaran tidak boleh sebelum tanggal mulai hutang.");
  const note = v.note.trim().replace(/\s+/g, " ");
  if (note.length > MAX_NOTE) return fail(`Catatan maksimal ${MAX_NOTE} karakter.`);
  return { ok: true, value: { amount, date: v.date, note } };
}

import { db, type RecurringRule } from "./db";
import { dateInputValue } from "./dateUtils";
import { buildTransaction, type ParsedTransaction } from "./transactionRules";
import { canRewindSchedule, nextOccurrenceAfter, parseDateKey, type ParsedRule } from "./recurringRules";
import { addDays } from "date-fns";

export interface PayResult {
  ruleId: string;
  txId: string;
  savedAt: Date;
  previous: { nextDueDate: string; lastPaidAt?: string };
  nextDueDate: string;
}
export type UndoResult = { ok: true } | { ok: false; error: string };

/**
 * Bayar satu jatuh tempo: buat transaksi expense biasa + majukan jadwal, ATOMIK
 * (keduanya berhasil atau keduanya batal). Jadwal dimajukan dari jatuh tempo yang dibayar,
 * bukan dari tanggal bayar, jadi bayar lebih awal/terlambat tidak menggeser jadwal.
 */
export async function payBill(ruleId: string, parsed: ParsedTransaction, now: Date = new Date()): Promise<PayResult> {
  return db.transaction("rw", db.transactions, db.recurringRules, async () => {
    const rule = await db.recurringRules.get(ruleId);
    if (!rule) throw new Error("Tagihan ini sudah tidak ada.");
    if (!rule.isActive) throw new Error("Tagihan ini sedang dijeda. Aktifkan dulu untuk membayarnya.");
    const nextDueDate = nextOccurrenceAfter(rule.anchorDate, rule.frequency, rule.nextDueDate);
    const txId = crypto.randomUUID();
    await db.transactions.add(buildTransaction(parsed, {
      id: txId, createdAt: now, updatedAt: now,
      recurringId: ruleId, recurringDue: rule.nextDueDate, ...(rule.lastPaidAt ? { recurringPrevPaidAt: rule.lastPaidAt } : {})
    }));
    await db.recurringRules.update(ruleId, { nextDueDate, lastPaidAt: dateInputValue(parsed.date) });
    return { ruleId, txId, savedAt: now, previous: { nextDueDate: rule.nextDueDate, lastPaidAt: rule.lastPaidAt }, nextDueDate };
  });
}

/** Batalkan pembayaran, hanya kalau tidak ada yang berubah sejak itu (transaksi dan jadwal masih persis hasil bayar). */
export async function undoPay(res: PayResult): Promise<UndoResult> {
  return db.transaction("rw", db.transactions, db.recurringRules, async () => {
    const [rule, tx] = await Promise.all([db.recurringRules.get(res.ruleId), db.transactions.get(res.txId)]);
    if (!tx || tx.deletedAt || tx.updatedAt.getTime() !== res.savedAt.getTime()) {
      return { ok: false as const, error: "Transaksi pembayaran sudah diubah atau dihapus, jadi tidak bisa dibatalkan otomatis." };
    }
    if (!rule || rule.nextDueDate !== res.nextDueDate) {
      return { ok: false as const, error: "Jadwal tagihan sudah berubah, jadi pembayaran tidak bisa dibatalkan otomatis." };
    }
    await db.transactions.delete(res.txId);
    await db.recurringRules.update(res.ruleId, { nextDueDate: res.previous.nextDueDate, lastPaidAt: res.previous.lastPaidAt });
    return { ok: true as const };
  });
}

/**
 * "Terakhir dibayar" setelah sebuah pembayaran hilang: tanggal pembayaran tertaut terbaru yang masih aktif, atau (kalau tidak ada)
 * nilai sebelum pembayaran itu. Pembayaran lama dari sebelum fitur tautan tidak punya tautan, jadi nilai sebelumnya yang menyelamatkannya.
 */
async function lastPaidFor(ruleId: string, excludeTxId: string, fallback?: string): Promise<string | undefined> {
  const days = (await db.transactions.toArray())
    .filter(t => t.recurringId === ruleId && !t.deletedAt && t.id !== excludeTxId)
    .map(t => dateInputValue(t.date))
    .sort();
  return days.length ? days[days.length - 1] : fallback;
}

export interface BillDeleteResult { rewound: boolean; ruleName?: string; nextDueDate?: string }

/**
 * Pindahkan transaksi pembayaran tagihan ke sampah. Dengan `rewind`, jadwal tagihan ikut dimundurkan ke jatuh tempo yang tadi
 * dilunasi, dalam satu transaksi database (gagal sebagian = tidak ada yang berubah). Mundur dilewati kalau jadwal sudah
 * berjalan lebih jauh sejak dialog dibuka; hasilnya melaporkan itu lewat `rewound: false`.
 */
export async function deleteBillPayment(txId: string, rewind: boolean, now: Date = new Date()): Promise<BillDeleteResult> {
  return db.transaction("rw", db.transactions, db.recurringRules, async () => {
    const tx = await db.transactions.get(txId);
    if (!tx || tx.deletedAt) throw new Error("Transaksi sudah tidak ada.");
    await db.transactions.update(txId, { deletedAt: now, updatedAt: now });
    if (!rewind) return { rewound: false };
    const rule = tx.recurringId ? await db.recurringRules.get(tx.recurringId) : undefined;
    if (!canRewindSchedule(rule, tx)) return { rewound: false };
    const lastPaidAt = await lastPaidFor(rule.id, txId, tx.recurringPrevPaidAt);
    await db.recurringRules.update(rule.id, { nextDueDate: tx.recurringDue!, lastPaidAt });
    return { rewound: true, ruleName: rule.name, nextDueDate: tx.recurringDue! };
  });
}

export interface BillRestoreResult { found: boolean; readvanced: boolean; ruleName?: string; nextDueDate?: string }

/**
 * Pulihkan transaksi dari sampah. Kalau itu pembayaran tagihan yang jadwalnya tadi dimundurkan (jadwal masih tepat di jatuh tempo
 * yang dilunasinya), jadwal dimajukan lagi supaya pembayaran dan jadwal kembali sejalan. Selain itu jadwal tidak disentuh.
 */
export async function restoreBillPayment(txId: string, now: Date = new Date()): Promise<BillRestoreResult> {
  return db.transaction("rw", db.transactions, db.recurringRules, async () => {
    const tx = await db.transactions.get(txId);
    if (!tx) return { found: false, readvanced: false };
    await db.transactions.update(txId, { deletedAt: undefined, updatedAt: now });
    const rule = tx.recurringId ? await db.recurringRules.get(tx.recurringId) : undefined;
    if (!rule || !tx.recurringDue || rule.nextDueDate !== tx.recurringDue) return { found: true, readvanced: false };
    const nextDueDate = nextOccurrenceAfter(rule.anchorDate, rule.frequency, tx.recurringDue);
    const days = (await db.transactions.toArray()).filter(t => t.recurringId === rule.id && !t.deletedAt).map(t => dateInputValue(t.date)).sort();
    await db.recurringRules.update(rule.id, { nextDueDate, lastPaidAt: days.length ? days[days.length - 1] : rule.lastPaidAt });
    return { found: true, readvanced: true, ruleName: rule.name, nextDueDate };
  });
}

export interface SkipResult { ruleId: string; previousDue: string; nextDueDate: string }

/** Lewati satu jatuh tempo tanpa mencatat transaksi (misalnya sudah dibayar di luar atau tidak berlaku bulan ini). */
export async function skipBill(ruleId: string): Promise<SkipResult> {
  return db.transaction("rw", db.recurringRules, async () => {
    const rule = await db.recurringRules.get(ruleId);
    if (!rule) throw new Error("Tagihan ini sudah tidak ada.");
    if (!rule.isActive) throw new Error("Tagihan ini sedang dijeda. Aktifkan dulu.");
    const nextDueDate = nextOccurrenceAfter(rule.anchorDate, rule.frequency, rule.nextDueDate);
    await db.recurringRules.update(ruleId, { nextDueDate });
    return { ruleId, previousDue: rule.nextDueDate, nextDueDate };
  });
}

export async function undoSkip(res: SkipResult): Promise<UndoResult> {
  return db.transaction("rw", db.recurringRules, async () => {
    const rule = await db.recurringRules.get(res.ruleId);
    if (!rule || rule.nextDueDate !== res.nextDueDate) return { ok: false as const, error: "Jadwal tagihan sudah berubah, jadi tidak bisa dibatalkan otomatis." };
    await db.recurringRules.update(res.ruleId, { nextDueDate: res.previousDue });
    return { ok: true as const };
  });
}

/**
 * Simpan tagihan (baru atau edit). Tanggal awal (anchor) hanya dipertahankan kalau jatuh tempo DAN frekuensi
 * tidak diubah; kalau salah satunya berubah, jadwal dimulai ulang dari tanggal yang dipilih.
 */
export async function saveRule(parsed: ParsedRule, existing?: RecurringRule): Promise<RecurringRule> {
  const keepAnchor = existing && parsed.dueDate === existing.nextDueDate && parsed.frequency === existing.frequency;
  const rule: RecurringRule = {
    id: existing?.id ?? crypto.randomUUID(),
    name: parsed.name,
    amount: parsed.amount,
    categoryId: parsed.categoryId,
    accountId: parsed.accountId,
    frequency: parsed.frequency,
    anchorDate: keepAnchor ? existing.anchorDate : parsed.dueDate,
    nextDueDate: parsed.dueDate,
    ...(existing?.lastPaidAt ? { lastPaidAt: existing.lastPaidAt } : {}),
    isActive: existing?.isActive ?? true
  };
  await db.recurringRules.put(rule);
  return rule;
}

/**
 * Jeda/aktifkan. Saat diaktifkan kembali dan jatuh tempo sudah lewat, jadwal digulirkan ke kemunculan
 * berikutnya mulai hari ini, supaya tagihan yang lama dijeda tidak kembali sebagai tumpukan "terlambat".
 */
export async function setRuleActive(ruleId: string, active: boolean, today: string): Promise<RecurringRule> {
  return db.transaction("rw", db.recurringRules, async () => {
    const rule = await db.recurringRules.get(ruleId);
    if (!rule) throw new Error("Tagihan ini sudah tidak ada.");
    let nextDueDate = rule.nextDueDate;
    if (active && nextDueDate < today) {
      const dayBefore = dateInputValue(addDays(parseDateKey(today), -1));
      nextDueDate = nextOccurrenceAfter(rule.anchorDate, rule.frequency, dayBefore);
    }
    await db.recurringRules.update(ruleId, { isActive: active, nextDueDate });
    return { ...rule, isActive: active, nextDueDate };
  });
}

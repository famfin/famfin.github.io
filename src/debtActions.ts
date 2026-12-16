import { db, formatRupiah, type Debt, type DebtPayment } from "./db";
import type { ParsedDebt, ParsedPayment } from "./debtRules";
import { buildTransaction, type ParsedTransaction } from "./transactionRules";

export type DebtResult = { ok: true } | { ok: false; error: string };

const sumPaid = (payments: DebtPayment[]) => payments.reduce((s, p) => s + p.amount, 0);

/**
 * Buat atau ubah catatan. Pengecekan dilakukan ULANG di dalam transaksi database: saat mengubah, pokok baru
 * tidak boleh lebih kecil dari total pembayaran yang sudah ada, dan jenis (hutang/piutang) tidak bisa diganti.
 * Opsional: `linkedTx` ikut mencatat transaksi di rekening dalam satu transaksi database (hanya saat membuat baru).
 */
export async function saveDebt(parsed: ParsedDebt, existingId?: string, linkedTx?: ParsedTransaction): Promise<Debt> {
  return db.transaction("rw", [db.debts, db.debtPayments, db.transactions], async () => {
    const now = new Date();
    if (!existingId) {
      const debt: Debt = { id: crypto.randomUUID(), ...parsed, createdAt: now };
      await db.debts.add(debt);
      if (linkedTx) {
        await db.transactions.add(buildTransaction(linkedTx, { id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
      }
      return debt;
    }
    const current = await db.debts.get(existingId);
    if (!current) throw new Error("Catatan ini sudah tidak ada.");
    const paid = sumPaid(await db.debtPayments.where("debtId").equals(existingId).toArray());
    if (parsed.principal < paid) throw new Error(`Nominal tidak boleh lebih kecil dari yang sudah dibayar (${formatRupiah(paid)}).`);
    // put() menimpa seluruh record, jadi dueDate lama ikut hilang kalau dikosongkan.
    const next: Debt = { id: current.id, direction: current.direction, person: parsed.person, principal: parsed.principal, startDate: parsed.startDate, ...(parsed.dueDate ? { dueDate: parsed.dueDate } : {}), note: parsed.note, createdAt: current.createdAt };
    await db.debts.put(next);
    return next;
  });
}

/** Catat pembayaran. Sisa dicek ulang di dalam transaksi supaya total pembayaran tidak pernah melebihi pokok. */
export async function addPayment(debtId: string, parsed: ParsedPayment, linkedTx?: ParsedTransaction): Promise<DebtPayment> {
  return db.transaction("rw", [db.debts, db.debtPayments, db.transactions], async () => {
    const now = new Date();
    const debt = await db.debts.get(debtId);
    if (!debt) throw new Error("Catatan ini sudah tidak ada.");
    const remaining = debt.principal - sumPaid(await db.debtPayments.where("debtId").equals(debtId).toArray());
    if (parsed.amount > remaining) throw new Error(`Nominal melebihi sisa (${formatRupiah(Math.max(0, remaining))}).`);
    if (parsed.date < debt.startDate) throw new Error("Tanggal pembayaran tidak boleh sebelum tanggal mulai hutang.");
    const payment: DebtPayment = { id: crypto.randomUUID(), debtId, ...parsed, createdAt: now };
    await db.debtPayments.add(payment);
    if (linkedTx) {
      await db.transactions.add(buildTransaction(linkedTx, { id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
    }
    return payment;
  });
}

export async function removePayment(id: string): Promise<void> {
  await db.debtPayments.delete(id);
}

/** Kembalikan pembayaran yang baru dihapus, kecuali induknya hilang atau sisanya sudah tidak cukup. */
export async function restorePayment(payment: DebtPayment): Promise<DebtResult> {
  return db.transaction("rw", db.debts, db.debtPayments, async () => {
    if (await db.debtPayments.get(payment.id)) return { ok: true as const };
    const debt = await db.debts.get(payment.debtId);
    if (!debt) return { ok: false as const, error: "Catatan hutangnya sudah tidak ada." };
    const remaining = debt.principal - sumPaid(await db.debtPayments.where("debtId").equals(debt.id).toArray());
    if (payment.amount > remaining) return { ok: false as const, error: "Nominal pembayaran itu sudah tidak muat di sisa hutang, jadi tidak bisa dikembalikan." };
    await db.debtPayments.put(payment);
    return { ok: true as const };
  });
}

export interface DeletedDebt { debt: Debt; payments: DebtPayment[] }

/** Hapus catatan beserta seluruh riwayat pembayarannya, atomik (tidak ada pembayaran yatim). */
export async function deleteDebt(id: string): Promise<DeletedDebt | null> {
  return db.transaction("rw", db.debts, db.debtPayments, async () => {
    const debt = await db.debts.get(id);
    if (!debt) return null;
    const payments = await db.debtPayments.where("debtId").equals(id).toArray();
    await db.debtPayments.bulkDelete(payments.map(p => p.id));
    await db.debts.delete(id);
    return { debt, payments };
  });
}

export async function restoreDebt(deleted: DeletedDebt): Promise<DebtResult> {
  return db.transaction("rw", db.debts, db.debtPayments, async () => {
    if (await db.debts.get(deleted.debt.id)) return { ok: true as const };
    await db.debts.put(deleted.debt);
    await db.debtPayments.bulkPut(deleted.payments);
    return { ok: true as const };
  });
}

import { db, type SavingsGoal } from "./db";
import type { ParsedAccount } from "./accountRules";
import { NEW_ACCOUNT, freeAccounts, type ParsedGoal } from "./savingsRules";

/**
 * Buat target. Kalau diminta rekening baru, rekening dan target dibuat ATOMIK
 * (tidak mungkin tersisa rekening yatim tanpa target, atau target tanpa rekening).
 */
export async function createGoal(parsed: ParsedGoal, newAccount?: ParsedAccount): Promise<SavingsGoal> {
  return db.transaction("rw", db.accounts, db.savingsGoals, async () => {
    let accountId = parsed.accountId;
    if (accountId === NEW_ACCOUNT) {
      if (!newAccount) throw new Error("Data rekening baru tidak ada.");
      accountId = crypto.randomUUID();
      await db.accounts.add({ id: accountId, ...newAccount, isActive: true, createdAt: new Date() });
    } else {
      // Cek ulang di dalam transaksi: rekening harus masih aktif dan belum dipakai target aktif lain.
      const [accounts, goals] = await Promise.all([db.accounts.toArray(), db.savingsGoals.toArray()]);
      if (!freeAccounts(accounts, goals).some(a => a.id === accountId)) throw new Error("Rekening ini sudah dipakai target lain atau tidak aktif.");
    }
    const goal: SavingsGoal = {
      id: crypto.randomUUID(), name: parsed.name, targetAmount: parsed.targetAmount, accountId,
      ...(parsed.targetDate ? { targetDate: parsed.targetDate } : {}), status: "active", createdAt: new Date()
    };
    await db.savingsGoals.add(goal);
    return goal;
  });
}

/** Ubah target. Mengganti rekening hanya ke rekening aktif yang masih bebas. */
export async function updateGoal(existing: SavingsGoal, parsed: ParsedGoal, newAccount?: ParsedAccount): Promise<SavingsGoal> {
  return db.transaction("rw", db.accounts, db.savingsGoals, async () => {
    const current = await db.savingsGoals.get(existing.id);
    if (!current) throw new Error("Target ini sudah tidak ada.");
    let accountId = parsed.accountId;
    if (accountId === NEW_ACCOUNT) {
      if (!newAccount) throw new Error("Data rekening baru tidak ada.");
      accountId = crypto.randomUUID();
      await db.accounts.add({ id: accountId, ...newAccount, isActive: true, createdAt: new Date() });
    } else if (current.status === "active") {
      const [accounts, goals] = await Promise.all([db.accounts.toArray(), db.savingsGoals.toArray()]);
      if (!freeAccounts(accounts, goals, current.id).some(a => a.id === accountId)) throw new Error("Rekening ini sudah dipakai target lain atau tidak aktif.");
    }
    const next: SavingsGoal = {
      id: current.id, name: parsed.name, targetAmount: parsed.targetAmount, accountId,
      ...(parsed.targetDate ? { targetDate: parsed.targetDate } : {}), status: current.status, createdAt: current.createdAt
    };
    await db.savingsGoals.put(next);
    return next;
  });
}

export type GoalStatusResult = { ok: true } | { ok: false; error: string };

/** Tandai selesai (misalnya uangnya sudah dipakai). Rekening jadi bebas untuk target lain. */
export async function markGoalDone(id: string): Promise<GoalStatusResult> {
  const goal = await db.savingsGoals.get(id);
  if (!goal) return { ok: false, error: "Target ini sudah tidak ada." };
  await db.savingsGoals.update(id, { status: "done" });
  return { ok: true };
}

/** Buka kembali target yang sudah selesai; ditolak kalau rekeningnya sudah dipakai target aktif lain atau tidak aktif. */
export async function reopenGoal(id: string): Promise<GoalStatusResult> {
  return db.transaction("rw", db.accounts, db.savingsGoals, async () => {
    const goal = await db.savingsGoals.get(id);
    if (!goal) return { ok: false as const, error: "Target ini sudah tidak ada." };
    const [accounts, goals] = await Promise.all([db.accounts.toArray(), db.savingsGoals.toArray()]);
    if (!freeAccounts(accounts, goals, id).some(a => a.id === goal.accountId)) {
      return { ok: false as const, error: "Rekening target ini sudah dipakai target aktif lain atau sedang diarsipkan, jadi tidak bisa dibuka kembali." };
    }
    await db.savingsGoals.update(id, { status: "active" });
    return { ok: true as const };
  });
}

/** Hapus target saja. Rekening dan semua transaksinya tidak disentuh. */
export async function deleteGoal(id: string): Promise<void> {
  await db.savingsGoals.delete(id);
}

/** Kembalikan target yang baru dihapus, kecuali rekeningnya sudah dipakai target aktif lain. */
export async function restoreGoal(goal: SavingsGoal): Promise<GoalStatusResult> {
  return db.transaction("rw", db.accounts, db.savingsGoals, async () => {
    if (await db.savingsGoals.get(goal.id)) return { ok: true as const };
    if (goal.status === "active") {
      const [accounts, goals] = await Promise.all([db.accounts.toArray(), db.savingsGoals.toArray()]);
      if (!freeAccounts(accounts, goals).some(a => a.id === goal.accountId)) {
        return { ok: false as const, error: "Rekening target ini sudah dipakai target lain atau tidak aktif, jadi tidak bisa dikembalikan." };
      }
    }
    await db.savingsGoals.put(goal);
    return { ok: true as const };
  });
}

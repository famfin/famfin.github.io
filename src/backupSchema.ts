import { z } from "zod";
import { isMonthKey } from "./budgetRules";
import { isDateKey } from "./recurringRules";

// Identitas format file backup. "Family Finance" adalah nama lama; backup lama tetap bisa di-restore.
export const APP_NAME = "FamFin";
const ACCEPTED_APP_IDS = ["FamFin", "Family Finance"] as const;
export const BACKUP_VERSION = 1;

// Wajib string ISO dulu, baru dikonversi ke Date. z.coerce.date() sendirian
// akan menerima null sebagai 1 Januari 1970.
const isoDate = z.string().pipe(z.coerce.date());
const id = z.string().min(1);

const accountSchema = z.object({
  id,
  name: z.string().min(1),
  type: z.enum(["cash", "bank", "ewallet"]),
  initialBalance: z.number().int(),
  isActive: z.boolean(),
  createdAt: isoDate
});

const categorySchema = z.object({
  id,
  name: z.string().min(1),
  type: z.enum(["income", "expense"]),
  isActive: z.boolean()
});

const dateKey = z.string().refine(isDateKey, "tanggal harus berformat yyyy-MM-dd dan nyata");

const transactionSchema = z
  .object({
    id,
    date: isoDate,
    type: z.enum(["income", "expense", "transfer"]),
    amount: z.number().int().positive(),
    accountId: id,
    toAccountId: id.optional(),
    categoryId: id.optional(),
    description: z.string(),
    createdAt: isoDate,
    updatedAt: isoDate,
    deletedAt: isoDate.optional(),
    recurringId: id.optional(),
    recurringDue: dateKey.optional(),
    recurringPrevPaidAt: dateKey.optional()
  })
  .superRefine((tx, ctx) => {
    if (tx.type === "transfer") {
      if (!tx.toAccountId) {
        ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "transfer wajib punya rekening tujuan" });
      } else if (tx.toAccountId === tx.accountId) {
        ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "rekening tujuan sama dengan rekening asal" });
      }
    } else if (!tx.categoryId) {
      ctx.addIssue({ code: "custom", path: ["categoryId"], message: "transaksi wajib punya kategori" });
    }
  });

const budgetItemSchema = z.object({
  id,
  month: z.string().refine(isMonthKey, "bulan harus berformat yyyy-MM"),
  categoryId: id,
  limit: z.number().int().positive()
});

const recurringRuleSchema = z.object({
  id,
  name: z.string().min(1),
  amount: z.number().int().positive(),
  categoryId: id,
  accountId: id,
  frequency: z.enum(["weekly", "monthly", "yearly"]),
  anchorDate: dateKey,
  nextDueDate: dateKey,
  lastPaidAt: dateKey.optional(),
  isActive: z.boolean()
});

const savingsGoalSchema = z.object({
  id,
  name: z.string().min(1),
  targetAmount: z.number().int().positive(),
  accountId: id,
  targetDate: dateKey.optional(),
  status: z.enum(["active", "done"]),
  createdAt: isoDate
});

const debtSchema = z.object({
  id,
  direction: z.enum(["owe", "lent"]),
  person: z.string().min(1),
  principal: z.number().int().positive(),
  startDate: dateKey,
  dueDate: dateKey.optional(),
  note: z.string(),
  createdAt: isoDate
});

const debtPaymentSchema = z.object({
  id,
  debtId: id,
  date: dateKey,
  amount: z.number().int().positive(),
  note: z.string(),
  createdAt: isoDate
});

const headerSchema = z.object({ app: z.enum(ACCEPTED_APP_IDS), version: z.literal(BACKUP_VERSION) });

// Pengaturan perangkat yang ikut dibawa backup. Opsional: backup lama tidak punya, dan app versi lama
// mengabaikan field ini (zod membuang key yang tak dikenal), jadi file baru tetap bisa dibuka di versi lama.
const settingsSchema = z.object({
  periodStartDay: z.number().int().min(1).max(28).optional()
});
export type BackupSettings = z.infer<typeof settingsSchema>;

const backupSchema = headerSchema.extend({
  settings: settingsSchema.optional(),
  data: z.object({
    accounts: z.array(accountSchema),
    categories: z.array(categorySchema),
    transactions: z.array(transactionSchema),
    // Backup sebelum fitur anggaran tidak punya field ini: dianggap kosong.
    budgetItems: z.array(budgetItemSchema).default([]),
    // Backup sebelum fitur tagihan rutin tidak punya field ini: dianggap kosong.
    recurringRules: z.array(recurringRuleSchema).default([]),
    // Backup sebelum fitur tabungan tidak punya field ini: dianggap kosong.
    savingsGoals: z.array(savingsGoalSchema).default([]),
    // Backup sebelum fitur hutang tidak punya dua field ini: dianggap kosong.
    debts: z.array(debtSchema).default([]),
    debtPayments: z.array(debtPaymentSchema).default([])
  })
});

export type BackupData = z.infer<typeof backupSchema>["data"];

function describeIssues(err: z.ZodError) {
  return err.issues
    .slice(0, 3)
    .map(i => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
}

const hasDuplicates = (ids: string[]) => ids.length !== new Set(ids).size;

/** Parse + validasi teks backup. Melempar Error berpesan jelas kalau ada yang salah. */
export function parseBackup(text: string): BackupData {
  return parseBackupFull(text).data;
}

/** Sama seperti parseBackup, tapi juga mengembalikan pengaturan perangkat (kosong untuk backup lama). */
export function parseBackupFull(text: string): { data: BackupData; settings: BackupSettings } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("File bukan JSON yang valid.");
  }

  if (!headerSchema.safeParse(raw).success) {
    throw new Error("Format backup tidak dikenali atau versinya tidak didukung.");
  }

  const result = backupSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Isi backup tidak valid — ${describeIssues(result.error)}`);
  }

  const { accounts, categories, transactions, budgetItems, recurringRules, savingsGoals, debts, debtPayments } = result.data.data;

  if (hasDuplicates(accounts.map(a => a.id))) throw new Error("Backup berisi ID rekening ganda.");
  if (hasDuplicates(categories.map(c => c.id))) throw new Error("Backup berisi ID kategori ganda.");
  if (hasDuplicates(transactions.map(t => t.id))) throw new Error("Backup berisi ID transaksi ganda.");

  const accountIds = new Set(accounts.map(a => a.id));
  const categoryType = new Map(categories.map(c => [c.id, c.type]));

  for (const tx of transactions) {
    if (!accountIds.has(tx.accountId)) {
      throw new Error(`Transaksi ${tx.id} merujuk rekening yang tidak ada di backup.`);
    }
    if (tx.toAccountId && !accountIds.has(tx.toAccountId)) {
      throw new Error(`Transaksi ${tx.id} merujuk rekening tujuan yang tidak ada di backup.`);
    }
    if (tx.type !== "transfer") {
      const catType = tx.categoryId ? categoryType.get(tx.categoryId) : undefined;
      if (!catType) throw new Error(`Transaksi ${tx.id} merujuk kategori yang tidak ada di backup.`);
      if (catType !== tx.type) throw new Error(`Transaksi ${tx.id}: jenis transaksi tidak cocok dengan kategorinya.`);
    }
  }

  if (hasDuplicates(budgetItems.map(b => b.id))) throw new Error("Backup berisi ID anggaran ganda.");
  const seenBudget = new Set<string>();
  for (const b of budgetItems) {
    const catType = categoryType.get(b.categoryId);
    if (!catType) throw new Error(`Anggaran ${b.id} merujuk kategori yang tidak ada di backup.`);
    if (catType !== "expense") throw new Error(`Anggaran ${b.id} harus memakai kategori pengeluaran.`);
    const key = `${b.month}|${b.categoryId}`;
    if (seenBudget.has(key)) throw new Error(`Backup berisi anggaran ganda untuk kategori yang sama di bulan ${b.month}.`);
    seenBudget.add(key);
  }

  if (hasDuplicates(recurringRules.map(r => r.id))) throw new Error("Backup berisi ID tagihan ganda.");
  for (const r of recurringRules) {
    if (!accountIds.has(r.accountId)) throw new Error(`Tagihan ${r.id} merujuk rekening yang tidak ada di backup.`);
    const catType = categoryType.get(r.categoryId);
    if (!catType) throw new Error(`Tagihan ${r.id} merujuk kategori yang tidak ada di backup.`);
    if (catType !== "expense") throw new Error(`Tagihan ${r.id} harus memakai kategori pengeluaran.`);
  }

  if (hasDuplicates(savingsGoals.map(g => g.id))) throw new Error("Backup berisi ID target tabungan ganda.");
  const activeGoalAccounts = new Set<string>();
  for (const g of savingsGoals) {
    if (!accountIds.has(g.accountId)) throw new Error(`Target tabungan ${g.id} merujuk rekening yang tidak ada di backup.`);
    if (g.status === "active") {
      if (activeGoalAccounts.has(g.accountId)) throw new Error("Backup berisi dua target tabungan aktif pada rekening yang sama.");
      activeGoalAccounts.add(g.accountId);
    }
  }

  if (hasDuplicates(debts.map(d => d.id))) throw new Error("Backup berisi ID hutang ganda.");
  if (hasDuplicates(debtPayments.map(p => p.id))) throw new Error("Backup berisi ID pembayaran hutang ganda.");
  const principalById = new Map(debts.map(d => [d.id, d.principal]));
  const paidById = new Map<string, number>();
  for (const d of debts) {
    if (d.dueDate && d.dueDate < d.startDate) throw new Error(`Hutang ${d.id}: jatuh tempo sebelum tanggal mulai.`);
  }
  for (const p of debtPayments) {
    if (!principalById.has(p.debtId)) throw new Error(`Pembayaran ${p.id} merujuk hutang yang tidak ada di backup.`);
    paidById.set(p.debtId, (paidById.get(p.debtId) ?? 0) + p.amount);
  }
  for (const [debtId, paid] of paidById) {
    if (paid > principalById.get(debtId)!) throw new Error(`Total pembayaran hutang ${debtId} melebihi nominalnya.`);
  }

  return { data: result.data.data, settings: result.data.settings ?? {} };
}

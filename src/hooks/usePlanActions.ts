import { useState } from "react";
import { db, type Account, type AccountType, type BudgetItem, type Category, type RecurringRule, type SavingsGoal, type Transaction } from "../db";
import { parseAccountInput, archiveBlocker } from "../accountRules";
import { parseLimit, shiftMonth, monthLabel, type BudgetRow } from "../budgetRules";
import {
  parseCategoryInput, usageOf, archiveBlocker as categoryArchiveBlocker, deleteBlocker as categoryDeleteBlocker,
  type CategoryType, type CategoryUsage
} from "../categoryRules";
import { saveCategory, setCategoryActive, deleteCategory, restoreCategory } from "../categoryActions";
import { parseRuleInput, type RuleFormValues } from "../recurringRules";
import { skipBill, undoSkip, saveRule, setRuleActive } from "../recurringActions";
import { NEW_ACCOUNT, parseGoalInput, type GoalFormValues } from "../savingsRules";
import { createGoal, updateGoal, markGoalDone, reopenGoal, deleteGoal, restoreGoal } from "../savingsActions";
import { formatDateKey } from "../RecurringPage";

export type BudgetForm = { categoryId: string; limit: string; editing: boolean };
export type CategoryForm = { id?: string; name: string; type: CategoryType; lockType: boolean; onSaved?: (id: string) => void };
export type RuleForm = RuleFormValues & { id?: string };
export type GoalForm = GoalFormValues & { id?: string };
export type AccountForm = { id?: string; name: string; type: AccountType; initialBalance: string };

export const EMPTY_ACCOUNT_FORM: AccountForm = { name: "", type: "bank", initialBalance: "" };

interface Deps {
  accounts: Account[];
  activeAccounts: Account[];
  categories: Category[];
  expenseCategories: Category[];
  budgetItems: BudgetItem[];
  budgetMonth: string;
  rules: RecurringRule[];
  goals: SavingsGoal[];
  catUsage: Map<string, CategoryUsage>;
  transactions: Transaction[];
  todayKey: string;
  refreshAndSyncAccount: () => Promise<void>;
  flash: (text: string, action?: { label: string; run: () => void }) => void;
}

export function usePlanActions({
  accounts, activeAccounts, categories, expenseCategories, budgetItems, budgetMonth,
  rules, goals, catUsage, todayKey, refreshAndSyncAccount, flash
}: Deps) {
  const [accountForm, setAccountForm] = useState<AccountForm | null>(null);
  const [accountError, setAccountError] = useState("");
  const [budgetForm, setBudgetForm] = useState<BudgetForm | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const [categoryForm, setCategoryForm] = useState<CategoryForm | null>(null);
  const [categoryError, setCategoryError] = useState("");
  const [ruleForm, setRuleForm] = useState<RuleForm | null>(null);
  const [ruleError, setRuleError] = useState("");
  const [goalForm, setGoalForm] = useState<GoalForm | null>(null);
  const [goalError, setGoalError] = useState("");

  // ---------- Rekening ----------
  function openAccountForm(initial: AccountForm) {
    setAccountError("");
    setAccountForm(initial);
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!accountForm) return;
    const parsed = parseAccountInput(accountForm, accounts, accountForm.id);
    if (!parsed.ok) { setAccountError(parsed.error); return; }
    if (accountForm.id) {
      await db.accounts.update(accountForm.id, parsed.value);
      flash("Rekening diperbarui.");
    } else {
      await db.accounts.add({ id: crypto.randomUUID(), ...parsed.value, isActive: true, createdAt: new Date() });
      flash("Rekening ditambahkan.");
    }
    setAccountForm(null);
    await refreshAndSyncAccount();
  }

  async function archiveAccount(a: Account & { balance: number }) {
    const blocked = archiveBlocker(a, accounts, goals);
    if (blocked) { flash(blocked); return; }
    await db.accounts.update(a.id, { isActive: false });
    await refreshAndSyncAccount();
    flash(`Rekening "${a.name}" diarsipkan.`, { label: "Urungkan", run: () => unarchiveAccount(a.id) });
  }

  async function unarchiveAccount(id: string) {
    await db.accounts.update(id, { isActive: true });
    await refreshAndSyncAccount();
    flash("Rekening diaktifkan kembali.");
  }

  // ---------- Anggaran ----------
  function openBudgetForm(f: BudgetForm) {
    setBudgetError("");
    setBudgetForm(f);
  }

  async function saveBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!budgetForm) return;
    const limit = parseLimit(budgetForm.limit);
    if (!limit.ok) { setBudgetError(limit.error); return; }
    const category = categories.find(c => c.id === budgetForm.categoryId && c.type === "expense" && (c.isActive || budgetForm.editing));
    if (!category) { setBudgetError("Pilih kategori pengeluaran."); return; }

    const existing = await db.budgetItems.where("[month+categoryId]").equals([budgetMonth, category.id]).first();
    if (existing && !budgetForm.editing) { setBudgetError("Kategori ini sudah punya anggaran bulan ini."); return; }
    await db.budgetItems.put({ id: existing?.id ?? crypto.randomUUID(), month: budgetMonth, categoryId: category.id, limit: limit.value });
    setBudgetForm(null);
    await refreshAndSyncAccount();
    flash(existing ? "Anggaran diperbarui." : "Anggaran ditambahkan.");
  }

  async function restoreBudget(item: BudgetItem) {
    const clash = await db.budgetItems.where("[month+categoryId]").equals([item.month, item.categoryId]).first();
    if (clash) { flash("Kategori itu sudah punya anggaran baru, jadi tidak bisa dikembalikan."); return; }
    await db.budgetItems.put(item);
    await refreshAndSyncAccount();
    flash("Anggaran dikembalikan.");
  }

  async function removeBudget(row: BudgetRow) {
    const item = budgetItems.find(i => i.id === row.itemId);
    if (!item) return;
    await db.budgetItems.delete(item.id);
    await refreshAndSyncAccount();
    flash(`Anggaran "${row.categoryName}" dihapus.`, { label: "Urungkan", run: () => restoreBudget(item) });
  }

  async function copyPreviousBudget() {
    const prev = shiftMonth(budgetMonth, -1);
    const all = await db.budgetItems.toArray();
    const have = new Set(all.filter(i => i.month === budgetMonth).map(i => i.categoryId));
    const toAdd = all.filter(i => i.month === prev && !have.has(i.categoryId));
    if (toAdd.length === 0) { flash("Tidak ada anggaran yang perlu disalin."); return; }
    await db.budgetItems.bulkAdd(toAdd.map(i => ({ id: crypto.randomUUID(), month: budgetMonth, categoryId: i.categoryId, limit: i.limit })));
    await refreshAndSyncAccount();
    flash(`${toAdd.length} anggaran disalin dari ${monthLabel(prev)}.`);
  }

  // ---------- Kategori ----------
  function openCategoryForm(f: CategoryForm) {
    setCategoryError("");
    setCategoryForm(f);
  }

  async function submitCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryForm) return;
    const parsed = parseCategoryInput(categoryForm, await db.categories.toArray(), categoryForm.id);
    if (!parsed.ok) { setCategoryError(parsed.error); return; }
    let id: string;
    try {
      id = await saveCategory(parsed.value, categoryForm.id);
    } catch (err) {
      setCategoryError(err instanceof Error ? err.message : "Gagal menyimpan kategori.");
      return;
    }
    const { onSaved } = categoryForm;
    const renamed = !!categoryForm.id;
    setCategoryForm(null);
    await refreshAndSyncAccount();
    onSaved?.(id);
    flash(renamed ? "Kategori diperbarui." : `Kategori "${parsed.value.name}" ditambahkan.`);
  }

  async function unarchiveCategory(id: string) {
    await setCategoryActive(id, true);
    await refreshAndSyncAccount();
    flash("Kategori diaktifkan kembali.");
  }

  async function archiveCategory(c: Category) {
    const blocked = categoryArchiveBlocker(c, categories);
    if (blocked) { flash(blocked); return; }
    await setCategoryActive(c.id, false);
    await refreshAndSyncAccount();
    flash(`Kategori "${c.name}" diarsipkan. Riwayatnya tetap tersimpan.`, { label: "Urungkan", run: () => unarchiveCategory(c.id) });
  }

  async function removeCategory(c: Category) {
    const blocked = categoryDeleteBlocker(c, categories, usageOf(catUsage, c.id));
    if (blocked) { flash(blocked); return; }
    try {
      const gone = await deleteCategory(c.id);
      await refreshAndSyncAccount();
      flash(`Kategori "${gone.name}" dihapus.`, { label: "Urungkan", run: async () => { await restoreCategory(gone); await refreshAndSyncAccount(); flash("Kategori dikembalikan."); } });
    } catch (err) {
      await refreshAndSyncAccount();
      flash(err instanceof Error ? err.message : "Gagal menghapus kategori.");
    }
  }

  // ---------- Tagihan rutin ----------
  function openRuleForm(r?: RecurringRule) {
    setRuleError("");
    setRuleForm(r
      ? { id: r.id, name: r.name, amount: String(r.amount), categoryId: r.categoryId,
          accountId: activeAccounts.some(a => a.id === r.accountId) ? r.accountId : activeAccounts[0]?.id ?? "",
          frequency: r.frequency, dueDate: r.nextDueDate }
      : { name: "", amount: "", categoryId: expenseCategories[0]?.id ?? "", accountId: activeAccounts[0]?.id ?? "", frequency: "monthly", dueDate: todayKey });
  }

  async function submitRule(e: React.FormEvent) {
    e.preventDefault();
    if (!ruleForm) return;
    const parsed = parseRuleInput(ruleForm, accounts, categories, ruleForm.id ? rules.find(r => r.id === ruleForm.id)?.categoryId : undefined);
    if (!parsed.ok) { setRuleError(parsed.error); return; }
    const existing = ruleForm.id ? await db.recurringRules.get(ruleForm.id) : undefined;
    if (ruleForm.id && !existing) { setRuleError("Tagihan ini sudah tidak ada."); return; }
    await saveRule(parsed.value, existing);
    setRuleForm(null);
    await refreshAndSyncAccount();
    flash(existing ? "Tagihan diperbarui." : "Tagihan ditambahkan.");
  }

  async function skipRule(r: RecurringRule) {
    try {
      const res = await skipBill(r.id);
      await refreshAndSyncAccount();
      flash(`"${r.name}" dilewati. Jatuh tempo berikutnya ${formatDateKey(res.nextDueDate)}.`, {
        label: "Urungkan",
        run: async () => { const u = await undoSkip(res); await refreshAndSyncAccount(); flash(u.ok ? "Dibatalkan." : u.error); }
      });
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal melewati tagihan.");
    }
  }

  async function toggleRule(r: RecurringRule) {
    try {
      await setRuleActive(r.id, !r.isActive, todayKey);
      await refreshAndSyncAccount();
      flash(r.isActive ? `"${r.name}" dijeda.` : `"${r.name}" diaktifkan kembali.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Gagal mengubah tagihan.");
    }
  }

  async function deleteRule(r: RecurringRule) {
    await db.recurringRules.delete(r.id);
    await refreshAndSyncAccount();
    flash(`Tagihan "${r.name}" dihapus. Transaksi yang sudah dicatat tidak ikut terhapus.`, {
      label: "Urungkan",
      run: async () => { await db.recurringRules.put(r); await refreshAndSyncAccount(); flash("Tagihan dikembalikan."); }
    });
  }

  // ---------- Tabungan ----------
  function openGoalForm(g?: SavingsGoal) {
    setGoalError("");
    setGoalForm(g
      ? { id: g.id, name: g.name, targetAmount: String(g.targetAmount), accountId: g.accountId, targetDate: g.targetDate ?? "" }
      : { name: "", targetAmount: "", accountId: NEW_ACCOUNT, targetDate: "" });
  }

  async function submitGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!goalForm) return;
    const existing = goalForm.id ? goals.find(g => g.id === goalForm.id) : undefined;
    const parsed = parseGoalInput(goalForm, accounts, goals, todayKey, existing);
    if (!parsed.ok) { setGoalError(parsed.error); return; }

    let newAccount;
    if (parsed.value.accountId === NEW_ACCOUNT) {
      const acc = parseAccountInput({ name: parsed.value.name, type: "bank", initialBalance: "" }, accounts);
      if (!acc.ok) { setGoalError(`${acc.error} Pilih rekening yang sudah ada atau ubah nama target.`); return; }
      newAccount = acc.value;
    }
    try {
      if (existing) await updateGoal(existing, parsed.value, newAccount);
      else await createGoal(parsed.value, newAccount);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : "Gagal menyimpan target.");
      return;
    }
    setGoalForm(null);
    await refreshAndSyncAccount();
    flash(existing ? "Target diperbarui." : newAccount ? `Target ditambahkan, rekening "${newAccount.name}" dibuat.` : "Target ditambahkan.");
  }

  async function reopen(g: SavingsGoal) {
    const r = await reopenGoal(g.id);
    await refreshAndSyncAccount();
    flash(r.ok ? `Target "${g.name}" dibuka kembali.` : r.error);
  }

  async function finishGoal(g: SavingsGoal) {
    const r = await markGoalDone(g.id);
    await refreshAndSyncAccount();
    flash(r.ok ? `Target "${g.name}" ditandai selesai. Rekeningnya bisa dipakai target lain.` : r.error, r.ok ? { label: "Urungkan", run: () => reopen(g) } : undefined);
  }

  async function removeGoal(g: SavingsGoal) {
    await deleteGoal(g.id);
    await refreshAndSyncAccount();
    flash(`Target "${g.name}" dihapus. Rekening dan transaksinya tidak ikut terhapus.`, {
      label: "Urungkan",
      run: async () => { const r = await restoreGoal(g); await refreshAndSyncAccount(); flash(r.ok ? "Target dikembalikan." : r.error); }
    });
  }

  return {
    accountForm, setAccountForm, accountError, openAccountForm, saveAccount, archiveAccount, unarchiveAccount,
    budgetForm, setBudgetForm, budgetError, openBudgetForm, saveBudget, removeBudget, copyPreviousBudget,
    categoryForm, setCategoryForm, categoryError, openCategoryForm, submitCategory, archiveCategory, unarchiveCategory, removeCategory,
    ruleForm, setRuleForm, ruleError, openRuleForm, submitRule, skipRule, toggleRule, deleteRule,
    goalForm, setGoalForm, goalError, openGoalForm, submitGoal, finishGoal, reopen, removeGoal
  };
}

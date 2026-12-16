import { useState } from "react";
import { db, formatRupiah, type Account, type Category, type RecurringRule, type SavingsGoal, type Transaction } from "../db";
import { dateInputValue, todayLocal } from "../dateUtils";
import { restoreBlocker } from "../accountRules";
import { parseTransactionInput, buildTransaction, type TransactionFormValues } from "../transactionRules";
import { canRewindSchedule } from "../recurringRules";
import { payBill, undoPay, deleteBillPayment, restoreBillPayment, type PayResult } from "../recurringActions";
import { formatDateKey } from "../RecurringPage";
import type { ConfirmState } from "../ConfirmDialog";

const money = formatRupiah;

interface Deps {
  accounts: Account[];
  activeAccounts: Account[];
  categories: Category[];
  live: Transaction[];
  trash: Transaction[];
  rules: RecurringRule[];
  goals: SavingsGoal[];
  balanceById: Map<string, number>;
  todayKey: string;
  refreshAndSyncAccount: () => Promise<void>;
  flash: (text: string, action?: { label: string; run: () => void }) => void;
  setConfirmState: (state: ConfirmState | null) => void;
  askPersistenceOnce: () => Promise<void>;
}

export function useTransactionActions({
  accounts, activeAccounts, categories, live, trash, rules, goals, balanceById, todayKey,
  refreshAndSyncAccount, flash, setConfirmState, askPersistenceOnce
}: Deps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<TransactionFormValues>({
    type: "expense", date: todayLocal(), amount: "", accountId: "", toAccountId: "",
    categoryId: "", description: ""
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [payingRuleId, setPayingRuleId] = useState<string | null>(null);
  const [savingGoalId, setSavingGoalId] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState<"deposit" | "withdraw">("deposit");
  const [txError, setTxError] = useState("");
  const [billDelete, setBillDelete] = useState<{ txId: string; ruleName: string; dueLabel: string } | null>(null);

  const payingRule = payingRuleId ? rules.find(r => r.id === payingRuleId) : undefined;
  const savingGoal = savingGoalId ? goals.find(g => g.id === savingGoalId) : undefined;
  const withdrawing = !!savingGoal && savingMode === "withdraw";
  const formKeepCategoryId = payingRule?.categoryId ?? (editingId ? live.find(x => x.id === editingId)?.categoryId : undefined);

  function syncDefaultAccount(active: Account[]) {
    setForm(f => ({ ...f, accountId: active.some(x => x.id === f.accountId) ? f.accountId : active[0]?.id || "" }));
  }

  function closeForm() {
    setShowForm(false);
    setTxError("");
    if (editingId || payingRuleId || savingGoalId) {
      setEditingId(null);
      setPayingRuleId(null);
      setSavingGoalId(null);
      setForm({ type: "expense", date: todayLocal(), amount: "", accountId: activeAccounts[0]?.id || "", toAccountId: "", categoryId: "", description: "" });
    }
  }

  function openEdit(id: string) {
    const t = live.find(x => x.id === id);
    if (!t) return;
    const blocked = restoreBlocker(t, accounts, "mengedit");
    if (blocked) { flash(blocked); return; }
    setTxError("");
    setSavingGoalId(null);
    setPayingRuleId(null);
    setEditingId(id);
    setForm({
      type: t.type, date: dateInputValue(t.date), amount: String(t.amount), accountId: t.accountId,
      toAccountId: t.toAccountId ?? "", categoryId: t.categoryId ?? "", description: t.description
    });
    setShowForm(true);
  }

  function duplicateTransaction(id: string) {
    const t = live.find(x => x.id === id);
    if (!t) return;
    if (activeAccounts.length === 0) { flash("Tidak ada rekening aktif untuk menyalin transaksi."); return; }
    const accId = activeAccounts.some(a => a.id === t.accountId) ? t.accountId : activeAccounts[0].id;
    const toAccId = t.type === "transfer" && t.toAccountId && activeAccounts.some(a => a.id === t.toAccountId && a.id !== accId) ? t.toAccountId : "";
    const catId = t.type !== "transfer" && t.categoryId && categories.some(c => c.id === t.categoryId && c.isActive) ? t.categoryId : "";
    setTxError("");
    setEditingId(null);
    setPayingRuleId(null);
    setSavingGoalId(null);
    setForm({
      type: t.type,
      date: todayKey,
      amount: String(t.amount),
      accountId: accId,
      toAccountId: toAccId,
      categoryId: catId,
      description: t.description
    });
    setShowForm(true);
  }

  function openPayRule(r: RecurringRule) {
    setEditingId(null);
    setSavingGoalId(null);
    setTxError("");
    setPayingRuleId(r.id);
    setForm({
      type: "expense", date: todayKey, amount: String(r.amount),
      accountId: activeAccounts.some(a => a.id === r.accountId) ? r.accountId : activeAccounts[0]?.id ?? "",
      toAccountId: "", categoryId: r.categoryId, description: r.name
    });
    setShowForm(true);
  }

  function openDeposit(g: SavingsGoal) {
    const source = activeAccounts.find(a => a.id !== g.accountId);
    if (!source) { flash("Belum ada rekening sumber dana selain rekening target ini. Tambahkan rekening dulu di halaman Rekening."); return; }
    setEditingId(null);
    setPayingRuleId(null);
    setTxError("");
    setSavingGoalId(g.id);
    setSavingMode("deposit");
    setForm({ type: "transfer", date: todayKey, amount: "", accountId: source.id, toAccountId: g.accountId, categoryId: "", description: `Setoran ${g.name}` });
    setShowForm(true);
  }

  function openWithdraw(g: SavingsGoal) {
    const saved = balanceById.get(g.accountId) ?? 0;
    if (saved <= 0) { flash(`Saldo "${g.name}" masih nol, belum ada yang bisa ditarik.`); return; }
    const dest = activeAccounts.find(a => a.id !== g.accountId);
    if (!dest) { flash("Belum ada rekening tujuan selain rekening target ini. Tambahkan rekening dulu di halaman Rekening."); return; }
    setEditingId(null);
    setPayingRuleId(null);
    setTxError("");
    setSavingGoalId(g.id);
    setSavingMode("withdraw");
    setForm({ type: "transfer", date: todayKey, amount: "", accountId: g.accountId, toAccountId: dest.id, categoryId: "", description: `Penarikan ${g.name}` });
    setShowForm(true);
  }

  async function undoPayment(res: PayResult) {
    const r = await undoPay(res);
    await refreshAndSyncAccount();
    flash(r.ok ? "Pembayaran dibatalkan." : r.error);
  }

  async function undoEdit(prev: Transaction, savedAt: Date) {
    const cur = await db.transactions.get(prev.id);
    if (!cur || cur.deletedAt || cur.updatedAt.getTime() !== savedAt.getTime()) {
      flash("Transaksi sudah berubah lagi, jadi edit ini tidak bisa dibatalkan.");
      return;
    }
    const blocked = restoreBlocker(prev, await db.accounts.toArray(), "mengembalikan");
    if (blocked) { flash(blocked); return; }
    await db.transactions.put(prev);
    await refreshAndSyncAccount();
    flash("Perubahan dibatalkan.");
  }

  async function submitTransaction(e: React.FormEvent) {
    e.preventDefault();
    const keepCategoryId = payingRule?.categoryId ?? (editingId ? live.find(x => x.id === editingId)?.categoryId : undefined);
    const parsed = parseTransactionInput(form, accounts, categories, keepCategoryId);
    if (!parsed.ok) { setTxError(parsed.error); return; }
    const now = new Date();

    if (payingRuleId) {
      try {
        const res = await payBill(payingRuleId, parsed.value, now);
        closeForm();
        await refreshAndSyncAccount();
        flash(`Tagihan dibayar. Jatuh tempo berikutnya ${formatDateKey(res.nextDueDate)}.`, { label: "Urungkan", run: () => undoPayment(res) });
        await askPersistenceOnce();
      } catch (err) {
        setTxError(err instanceof Error ? err.message : "Gagal membayar tagihan.");
      }
      return;
    }

    if (editingId) {
      const prev = await db.transactions.get(editingId);
      if (!prev || prev.deletedAt) { closeForm(); await refreshAndSyncAccount(); flash("Transaksi sudah tidak ada."); return; }
      const blocked = restoreBlocker(prev, await db.accounts.toArray(), "mengedit");
      if (blocked) { setTxError(blocked); return; }
      await db.transactions.put(buildTransaction(parsed.value, {
        id: prev.id, createdAt: prev.createdAt, updatedAt: now,
        recurringId: prev.recurringId, recurringDue: prev.recurringDue, recurringPrevPaidAt: prev.recurringPrevPaidAt
      }));
      closeForm();
      await refreshAndSyncAccount();
      flash("Transaksi diperbarui.", { label: "Urungkan", run: () => undoEdit(prev, now) });
      return;
    }

    if (withdrawing && savingGoal) {
      if (parsed.value.accountId !== savingGoal.accountId) { setTxError("Penarikan harus dari rekening target tabungan."); return; }
      const saved = balanceById.get(savingGoal.accountId) ?? 0;
      if (parsed.value.amount > saved) { setTxError(`Nominal melebihi saldo tabungan (${money(saved)}).`); return; }
    }
    await db.transactions.add(buildTransaction(parsed.value, { id: crypto.randomUUID(), createdAt: now, updatedAt: now }));
    if (savingGoal) {
      closeForm();
      flash(withdrawing
        ? `Penarikan ${money(parsed.value.amount)} dari "${savingGoal.name}" dicatat.`
        : `Setoran ${money(parsed.value.amount)} ke "${savingGoal.name}" dicatat.`);
    } else {
      setShowForm(false);
      setTxError("");
      setForm(f => ({ ...f, amount: "", description: "", categoryId: "", toAccountId: "" }));
      flash("Transaksi berhasil disimpan.");
    }
    await refreshAndSyncAccount();
    await askPersistenceOnce();
  }

  async function trashTransaction(id: string, rewind: boolean) {
    const linked = !!(await db.transactions.get(id))?.recurringId;
    let message = "Transaksi dipindahkan ke sampah.";
    if (linked) {
      try {
        const res = await deleteBillPayment(id, rewind);
        if (res.rewound) message = `Pembayaran "${res.ruleName}" dihapus. Jadwal tagihan dimundurkan ke ${formatDateKey(res.nextDueDate!)}.`;
        else if (rewind) message = "Transaksi dipindahkan ke sampah. Jadwal tagihan tidak dimundurkan karena sudah berjalan lebih jauh.";
      } catch (err) {
        await refreshAndSyncAccount();
        flash(err instanceof Error ? err.message : "Gagal menghapus transaksi.");
        return;
      }
    } else {
      const now = new Date();
      await db.transactions.update(id, { deletedAt: now, updatedAt: now });
    }
    await refreshAndSyncAccount();
    flash(message, { label: "Urungkan", run: () => restoreTransaction(id) });
  }

  async function deleteTransaction(id: string) {
    const tx = await db.transactions.get(id);
    if (tx?.recurringId && !tx.deletedAt) {
      const rule = await db.recurringRules.get(tx.recurringId);
      if (canRewindSchedule(rule, tx)) {
        setBillDelete({ txId: id, ruleName: rule.name, dueLabel: formatDateKey(tx.recurringDue!) });
        return;
      }
    }
    await trashTransaction(id, false);
  }

  async function chooseBillDelete(rewind: boolean) {
    const pending = billDelete;
    if (!pending) return;
    setBillDelete(null);
    await trashTransaction(pending.txId, rewind);
  }

  async function restoreTransaction(id: string) {
    const tx = await db.transactions.get(id);
    if (!tx) return;
    const blocked = restoreBlocker(tx, await db.accounts.toArray());
    if (blocked) { flash(blocked); return; }
    const res = await restoreBillPayment(id);
    await refreshAndSyncAccount();
    flash(res.readvanced
      ? `Transaksi dipulihkan. Jadwal tagihan "${res.ruleName}" dimajukan lagi ke ${formatDateKey(res.nextDueDate!)}.`
      : "Transaksi dipulihkan.");
  }

  function purgeTransaction(id: string) {
    setConfirmState({
      title: "Hapus permanen?",
      message: "Hapus permanen transaksi ini? Tindakan ini tidak bisa dibatalkan.",
      confirmLabel: "Hapus permanen",
      danger: true,
      onConfirm: async () => {
        await db.transactions.delete(id);
        await refreshAndSyncAccount();
        flash("Transaksi dihapus permanen.");
      }
    });
  }

  function emptyTrash() {
    if (trash.length === 0) return;
    const count = trash.length;
    const ids = trash.map(t => t.id);
    setConfirmState({
      title: "Kosongkan sampah?",
      message: `Hapus permanen ${count} transaksi di sampah? Tindakan ini tidak bisa dibatalkan.`,
      confirmLabel: "Kosongkan sampah",
      danger: true,
      onConfirm: async () => {
        await db.transactions.bulkDelete(ids);
        await refreshAndSyncAccount();
        flash("Sampah dikosongkan.");
      }
    });
  }

  return {
    showForm, setShowForm, form, setForm, editingId, payingRule, savingGoal, withdrawing,
    txError, billDelete, setBillDelete, formKeepCategoryId,
    syncDefaultAccount, closeForm, openEdit, duplicateTransaction, openPayRule, openDeposit, openWithdraw,
    submitTransaction, deleteTransaction, chooseBillDelete, restoreTransaction, purgeTransaction, emptyTrash
  };
}

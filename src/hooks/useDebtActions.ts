import { useState } from "react";
import { formatRupiah, type Account, type Category, type Debt, type DebtPayment } from "../db";
import { debtProgress, paymentsByDebt, parseDebtInput, parsePaymentInput, type DebtFormValues } from "../debtRules";
import { saveDebt, addPayment, removePayment, restorePayment, deleteDebt, restoreDebt } from "../debtActions";
import { parseTransactionInput, type ParsedTransaction } from "../transactionRules";
import { debtGroupLabel } from "../DebtPage";
import type { PayFormState } from "../DebtPayModal";

export type DebtForm = DebtFormValues & { id?: string; recordTx: boolean; accountId: string; categoryId: string };

const money = formatRupiah;

interface Deps {
  accounts: Account[];
  activeAccounts: Account[];
  categories: Category[];
  incomeCategories: Category[];
  expenseCategories: Category[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  todayKey: string;
  refreshAndSyncAccount: () => Promise<void>;
  flash: (text: string, action?: { label: string; run: () => void }) => void;
  askPersistenceOnce: () => Promise<void>;
}

export function useDebtActions({
  accounts, activeAccounts, categories, incomeCategories, expenseCategories,
  debts, debtPayments, todayKey, refreshAndSyncAccount, flash, askPersistenceOnce
}: Deps) {
  const [debtForm, setDebtForm] = useState<DebtForm | null>(null);
  const [debtError, setDebtError] = useState("");
  const [payForm, setPayForm] = useState<PayFormState | null>(null);
  const [payError, setPayError] = useState("");

  const payingDebt = payForm ? debts.find(d => d.id === payForm.debtId) : undefined;

  function defaultDebtCat(direction: "owe" | "lent", forInitialLoan: boolean): string {
    const needIncome = forInitialLoan ? direction === "owe" : direction === "lent";
    const list = needIncome ? incomeCategories : expenseCategories;
    return list[list.length - 1]?.id ?? list[0]?.id ?? "";
  }

  function openDebtForm(d?: Debt) {
    setDebtError("");
    setDebtForm(d
      ? {
          id: d.id, direction: d.direction, person: d.person, amount: String(d.principal),
          startDate: d.startDate, dueDate: d.dueDate ?? "", note: d.note,
          recordTx: false, accountId: activeAccounts[0]?.id ?? "", categoryId: ""
        }
      : {
          direction: "owe", person: "", amount: "", startDate: todayKey, dueDate: "", note: "",
          recordTx: false, accountId: activeAccounts[0]?.id ?? "", categoryId: defaultDebtCat("owe", true)
        });
  }

  async function submitDebt(e: React.FormEvent) {
    e.preventDefault();
    if (!debtForm) return;
    const existing = debtForm.id ? debts.find(d => d.id === debtForm.id) : undefined;
    const paid = existing ? (paymentsByDebt(debtPayments).get(existing.id) ?? []).reduce((s, p) => s + p.amount, 0) : 0;
    const parsed = parseDebtInput(debtForm, paid);
    if (!parsed.ok) { setDebtError(parsed.error); return; }

    let linkedTx: ParsedTransaction | undefined;
    if (!existing && debtForm.recordTx) {
      const txType = parsed.value.direction === "owe" ? "income" : "expense";
      const txRes = parseTransactionInput(
        {
          type: txType,
          date: parsed.value.startDate,
          amount: String(parsed.value.principal),
          accountId: debtForm.accountId,
          toAccountId: "",
          categoryId: debtForm.categoryId,
          description: `${debtGroupLabel(parsed.value)}${parsed.value.note ? ` · ${parsed.value.note}` : ""}`
        },
        accounts,
        categories
      );
      if (!txRes.ok) { setDebtError(txRes.error); return; }
      linkedTx = txRes.value;
    }

    try {
      await saveDebt(parsed.value, existing?.id, linkedTx);
    } catch (err) {
      setDebtError(err instanceof Error ? err.message : "Gagal menyimpan catatan.");
      return;
    }
    setDebtForm(null);
    await refreshAndSyncAccount();
    flash(existing ? "Catatan diperbarui." : linkedTx ? "Catatan dan transaksi rekening ditambahkan." : "Catatan ditambahkan.");
    await askPersistenceOnce();
  }

  function openPayForm(d: Debt) {
    const pr = debtProgress(d, paymentsByDebt(debtPayments).get(d.id) ?? [], todayKey);
    if (pr.settled) { flash("Catatan ini sudah lunas."); return; }
    setPayError("");
    setPayForm({
      debtId: d.id,
      amount: "",
      date: todayKey < d.startDate ? d.startDate : todayKey,
      note: "",
      recordTx: false,
      accountId: activeAccounts[0]?.id ?? "",
      categoryId: defaultDebtCat(d.direction, false)
    });
  }

  async function undoDebtPayment(payment: DebtPayment) {
    await removePayment(payment.id);
    await refreshAndSyncAccount();
    flash("Pembayaran dibatalkan.");
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payForm || !payingDebt) return;
    const remaining = debtProgress(payingDebt, paymentsByDebt(debtPayments).get(payingDebt.id) ?? [], todayKey).remaining;
    const parsed = parsePaymentInput(payForm, payingDebt, remaining);
    if (!parsed.ok) { setPayError(parsed.error); return; }

    let linkedTx: ParsedTransaction | undefined;
    if (payForm.recordTx) {
      const txType = payingDebt.direction === "owe" ? "expense" : "income";
      const txRes = parseTransactionInput(
        {
          type: txType,
          date: parsed.value.date,
          amount: String(parsed.value.amount),
          accountId: payForm.accountId,
          toAccountId: "",
          categoryId: payForm.categoryId,
          description: `${payingDebt.direction === "owe" ? "Bayar" : "Terima"} ${debtGroupLabel(payingDebt)}${parsed.value.note ? ` · ${parsed.value.note}` : ""}`
        },
        accounts,
        categories
      );
      if (!txRes.ok) { setPayError(txRes.error); return; }
      linkedTx = txRes.value;
    }

    let payment: DebtPayment;
    try {
      payment = await addPayment(payingDebt.id, parsed.value, linkedTx);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Gagal mencatat pembayaran.");
      return;
    }
    setPayForm(null);
    await refreshAndSyncAccount();
    const left = remaining - parsed.value.amount;
    flash(
      left === 0 ? `Lunas! ${debtGroupLabel(payingDebt)} sudah selesai.` : `Pembayaran ${money(parsed.value.amount)} dicatat. Sisa ${money(left)}.`,
      linkedTx ? undefined : { label: "Urungkan", run: () => undoDebtPayment(payment) }
    );
    await askPersistenceOnce();
  }

  async function deletePaymentRow(payment: DebtPayment) {
    await removePayment(payment.id);
    await refreshAndSyncAccount();
    flash("Pembayaran dihapus.", {
      label: "Urungkan",
      run: async () => { const r = await restorePayment(payment); await refreshAndSyncAccount(); flash(r.ok ? "Pembayaran dikembalikan." : r.error); }
    });
  }

  async function removeDebt(d: Debt) {
    const deleted = await deleteDebt(d.id);
    await refreshAndSyncAccount();
    if (!deleted) { flash("Catatan ini sudah tidak ada."); return; }
    flash(`${debtGroupLabel(d)} dihapus beserta riwayat pembayarannya.`, {
      label: "Urungkan",
      run: async () => { const r = await restoreDebt(deleted); await refreshAndSyncAccount(); flash(r.ok ? "Catatan dikembalikan." : r.error); }
    });
  }

  return {
    debtForm, setDebtForm, debtError, payForm, setPayForm, payError, payingDebt,
    defaultDebtCat, openDebtForm, submitDebt, openPayForm, submitPayment, deletePaymentRow, removeDebt
  };
}

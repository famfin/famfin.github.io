import { X } from "lucide-react";
import type { Account, Category, RecurringRule, SavingsGoal } from "./db";
import { selectableCategories, type CategoryType } from "./categoryRules";
import type { TransactionFormValues } from "./transactionRules";
import { formatDateKey } from "./RecurringPage";
import { AmountField } from "./AmountField";

interface Props {
  form: TransactionFormValues;
  setForm: React.Dispatch<React.SetStateAction<TransactionFormValues>>;
  error: string;
  editingId: string | null;
  payingRule?: RecurringRule;
  savingGoal?: SavingsGoal;
  withdrawing: boolean;
  activeAccounts: Account[];
  categories: Category[];
  keepCategoryId?: string;
  onAddCategory: (type: CategoryType) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function TransactionModal({
  form, setForm, error, editingId, payingRule, savingGoal, withdrawing,
  activeAccounts, categories, keepCategoryId, onAddCategory, onSubmit, onClose
}: Props) {
  const title = savingGoal
    ? (withdrawing ? "Tarik dari tabungan" : "Setor ke tabungan")
    : payingRule
      ? "Bayar tagihan"
      : editingId
        ? "Edit transaksi"
        : "Catat transaksi";

  const subtitle = savingGoal
    ? (withdrawing ? `${savingGoal.name} · transfer dari rekening target` : `${savingGoal.name} · transfer ke rekening target`)
    : payingRule
      ? `${payingRule.name} · jatuh tempo ${formatDateKey(payingRule.nextDueDate)}`
      : editingId
        ? "Ubah detail transaksi ini."
        : "Masukkan aktivitas keuangan baru.";

  const submitLabel = savingGoal
    ? (withdrawing ? "Tarik" : "Setor")
    : payingRule
      ? "Bayar & catat"
      : editingId
        ? "Simpan perubahan"
        : "Simpan transaksi";

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" onSubmit={onSubmit} aria-label={title}>
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}><X /></button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {!payingRule && !savingGoal && (
          <div className="type-switch">
            {(["expense", "income", "transfer"] as const).map(type => (
              <button
                type="button"
                key={type}
                className={form.type === type ? `selected ${type}` : ""}
                onClick={() => setForm(f => ({ ...f, type, categoryId: "", toAccountId: "" }))}
              >
                {type === "expense" ? "Pengeluaran" : type === "income" ? "Pemasukan" : "Transfer"}
              </button>
            ))}
          </div>
        )}
        <AmountField
          label="Nominal (Rp)"
          required
          value={form.amount}
          onChange={amount => setForm(f => ({ ...f, amount }))}
        />
        <label className="field">
          <span>Tanggal</span>
          <input required type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
        </label>
        <label className="field">
          <span>{form.type === "transfer" ? "Rekening asal" : "Rekening"}</span>
          <select required disabled={withdrawing} value={form.accountId} onChange={e => setForm(f => ({ ...f, accountId: e.target.value }))}>
            {activeAccounts.filter(a => !savingGoal || (withdrawing ? a.id === savingGoal.accountId : a.id !== savingGoal.accountId)).map(a => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </label>
        {form.type === "transfer" ? (
          <label className="field">
            <span>Rekening tujuan</span>
            <select required disabled={!!savingGoal && !withdrawing} value={form.toAccountId} onChange={e => setForm(f => ({ ...f, toAccountId: e.target.value }))}>
              <option value="">Pilih rekening</option>
              {activeAccounts.filter(a => a.id !== form.accountId).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        ) : (
          <>
            <label className="field">
              <span>Kategori</span>
              <select required value={form.categoryId} onChange={e => setForm(f => ({ ...f, categoryId: e.target.value }))}>
                <option value="">Pilih kategori</option>
                {selectableCategories(categories, form.type as CategoryType, keepCategoryId).map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            {!payingRule && (
              <button type="button" className="text-button inline-add" onClick={() => onAddCategory(form.type as CategoryType)}>
                + Kategori baru
              </button>
            )}
          </>
        )}
        <label className="field">
          <span>Keterangan</span>
          <input value={form.description} placeholder="Contoh: Belanja mingguan" onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Batal</button>
          <button className="primary-button" type="submit">{submitLabel}</button>
        </div>
      </form>
    </div>
  );
}

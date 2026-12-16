import { X } from "lucide-react";
import { formatRupiah, type Account, type Category, type Debt, type DebtPayment } from "./db";
import { MAX_NOTE, debtProgress, paymentsByDebt, type PaymentFormValues } from "./debtRules";
import { selectableCategories } from "./categoryRules";
import { debtGroupLabel } from "./DebtPage";
import { AmountField } from "./AmountField";

export type PayFormState = PaymentFormValues & {
  debtId: string;
  recordTx: boolean;
  accountId: string;
  categoryId: string;
};

interface Props {
  form: PayFormState;
  setForm: React.Dispatch<React.SetStateAction<PayFormState | null>>;
  debt: Debt;
  debtPayments: DebtPayment[];
  todayKey: string;
  activeAccounts: Account[];
  categories: Category[];
  error: string;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function DebtPayModal({
  form, setForm, debt, debtPayments, todayKey, activeAccounts, categories, error, onSubmit, onClose
}: Props) {
  const remaining = debtProgress(debt, paymentsByDebt(debtPayments).get(debt.id) ?? [], todayKey).remaining;
  const txType = debt.direction === "owe" ? "expense" : "income";
  const txCats = selectableCategories(categories, txType);

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" onSubmit={onSubmit} aria-label="Catat pembayaran">
        <div className="modal-header">
          <div>
            <h2>{debt.direction === "owe" ? "Bayar hutang" : "Terima pembayaran"}</h2>
            <p>{debtGroupLabel(debt)} · sisa {formatRupiah(remaining)}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}><X /></button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        <AmountField
          label="Nominal (Rp)"
          autoFocus
          value={form.amount}
          onChange={amount => setForm(f => f && ({ ...f, amount }))}
        />
        <label className="field">
          <span>Tanggal</span>
          <input required type="date" value={form.date} onChange={e => setForm(f => f && ({ ...f, date: e.target.value }))} />
        </label>
        <label className="field">
          <span>Catatan (opsional)</span>
          <input maxLength={MAX_NOTE} placeholder="Contoh: Cicilan ke-1" value={form.note} onChange={e => setForm(f => f && ({ ...f, note: e.target.value }))} />
        </label>
        {activeAccounts.length > 0 && txCats.length > 0 && (
          <div className="linked-tx-box">
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={form.recordTx}
                onChange={e => setForm(f => f && ({ ...f, recordTx: e.target.checked }))}
              />
              <span>Catat juga ke transaksi rekening</span>
            </label>
            {form.recordTx && (
              <div className="linked-tx-fields">
                <label className="field">
                  <span>Rekening</span>
                  <select value={form.accountId} onChange={e => setForm(f => f && ({ ...f, accountId: e.target.value }))}>
                    {activeAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span>Kategori ({txType === "expense" ? "Pengeluaran" : "Pemasukan"})</span>
                  <select value={form.categoryId} onChange={e => setForm(f => f && ({ ...f, categoryId: e.target.value }))}>
                    {txCats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              </div>
            )}
          </div>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Batal</button>
          <button className="primary-button" type="submit">Simpan pembayaran</button>
        </div>
      </form>
    </div>
  );
}

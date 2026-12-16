import { Wallet, TrendingUp, TrendingDown, ArrowLeftRight, Trash2, Undo2, Pencil, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { monthLabel } from "./budgetRules";
import { formatRupiah, type Account, type Category, type Transaction } from "./db";

export const MASKED_AMOUNT = "Rp ••••••";
export const displayMoney = (value: number, hidden = false) => (hidden ? MASKED_AMOUNT : formatRupiah(value));

const dateMedium = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty-state">
      <div className="empty-icon"><Wallet size={22} /></div>
      <p>{text}</p>
    </div>
  );
}

export function TransactionRow({
  tx, accounts, categories, hideAmount = false, onEdit
}: {
  tx: Transaction; accounts: Account[]; categories: Category[]; hideAmount?: boolean; onEdit?: (id: string) => void;
}) {
  const isIncome = tx.type === "income";
  const content = (
    <>
      <div className={`transaction-icon ${tx.type}`}>
        {isIncome ? <TrendingUp size={17} /> : tx.type === "expense" ? <TrendingDown size={17} /> : <ArrowLeftRight size={17} />}
      </div>
      <div className="transaction-info">
        <strong>{tx.description}</strong>
        <small>
          {categories.find(c => c.id === tx.categoryId)?.name || (tx.type === "transfer" ? "Transfer" : "Lainnya")} · {accounts.find(a => a.id === tx.accountId)?.name}
        </small>
      </div>
      <b className={`amount ${tx.type}`}>
        {hideAmount ? MASKED_AMOUNT : `${isIncome ? "+" : tx.type === "expense" ? "-" : ""}${formatRupiah(tx.amount)}`}
      </b>
    </>
  );

  if (onEdit) {
    return (
      <button type="button" className="transaction-row interactive" aria-label={`Edit transaksi: ${tx.description}`} onClick={() => onEdit(tx.id)}>
        {content}
      </button>
    );
  }
  return <div className="transaction-row">{content}</div>;
}

interface TableProps {
  txs: Transaction[];
  accounts: Account[]; // semua rekening, termasuk yang diarsipkan, supaya nama tetap tampil
  categories: Category[];
  mode: "live" | "trash";
  emptyText: string;
  onEdit?: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onDelete?: (id: string) => void;
  onRestore?: (id: string) => void;
  onPurge?: (id: string) => void;
}

export function TransactionTable({ txs, accounts, categories, mode, emptyText, onEdit, onDuplicate, onDelete, onRestore, onPurge }: TableProps) {
  const accountName = (id?: string) => accounts.find(a => a.id === id)?.name || "—";
  return (
    <div className="panel table-panel">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Tanggal</th><th>Deskripsi</th><th>Kategori</th><th>Rekening</th><th>Jenis</th>
              <th className="align-right">Nominal</th>
              {mode === "trash" && <th>Dihapus</th>}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {txs.map(t => (
              <tr key={t.id} className={mode === "trash" ? "deleted-row" : ""}>
                <td className="c-date">{dateMedium.format(t.date)}</td>
                <td className="c-desc"><strong>{t.description}</strong>{t.recurringId && <span className="tx-tag" title="Pembayaran tagihan rutin">Tagihan</span>}</td>
                <td className="c-cat">{categories.find(c => c.id === t.categoryId)?.name || "—"}</td>
                <td className="c-acc">{accountName(t.accountId)}{t.type === "transfer" ? ` → ${accountName(t.toAccountId)}` : ""}</td>
                <td className="c-type"><span className={`type-pill ${t.type}`}>{t.type === "income" ? "Masuk" : t.type === "expense" ? "Keluar" : "Transfer"}</span></td>
                <td className={`align-right c-amt amount ${t.type}`}>
                  {t.type === "expense" ? "-" : t.type === "income" ? "+" : ""}{formatRupiah(t.amount)}
                </td>
                {mode === "trash" && <td className="c-del">Dihapus: {t.deletedAt ? dateMedium.format(t.deletedAt) : "—"}</td>}
                <td className="align-right c-act">
                  {mode === "live" ? (
                    <>
                      <button className="icon-button" title="Edit transaksi" aria-label={`Edit transaksi: ${t.description}`} onClick={() => onEdit?.(t.id)}>
                        <Pencil size={16} />
                      </button>
                      {onDuplicate && (
                        <button className="icon-button" title="Duplikat transaksi" aria-label={`Duplikat transaksi: ${t.description}`} onClick={() => onDuplicate(t.id)}>
                          <Copy size={16} />
                        </button>
                      )}
                      <button className="icon-button danger" title="Hapus transaksi" aria-label={`Hapus transaksi: ${t.description}`} onClick={() => onDelete?.(t.id)}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="icon-button" title="Pulihkan" aria-label={`Pulihkan transaksi: ${t.description}`} onClick={() => onRestore?.(t.id)}>
                        <Undo2 size={16} />
                      </button>
                      <button className="icon-button danger" title="Hapus permanen" aria-label={`Hapus permanen: ${t.description}`} onClick={() => onPurge?.(t.id)}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {txs.length === 0 && <Empty text={emptyText} />}
      </div>
    </div>
  );
}

export function MonthSwitch({ month, isCurrentMonth, onShift, onGoCurrent }: { month: string; isCurrentMonth: boolean; onShift: (delta: number) => void; onGoCurrent: () => void }) {
  return (
    <div className="month-switch">
      <button className="icon-button" aria-label="Bulan sebelumnya" onClick={() => onShift(-1)}><ChevronLeft size={18} /></button>
      <strong aria-live="polite">{monthLabel(month)}</strong>
      <button className="icon-button" aria-label="Bulan berikutnya" onClick={() => onShift(1)}><ChevronRight size={18} /></button>
      {!isCurrentMonth && <button className="text-button" onClick={onGoCurrent}>Kembali ke bulan ini</button>}
    </div>
  );
}

import { Pencil, Plus, Trash2 } from "lucide-react";
import { formatRupiah, type Debt, type DebtPayment } from "./db";
import { DIRECTION_LABEL, debtProgress, debtTotals, paymentsByDebt, sortOpenDebts, type DebtDirection } from "./debtRules";
import { describeDue, type DueState } from "./recurringRules";
import { formatDateKey } from "./RecurringPage";
import { Empty } from "./components";

const money = formatRupiah;

const PILL: Record<DueState, string> = { overdue: "over", today: "warn", soon: "warn", later: "info" };
const PILL_LABEL: Record<DueState, string> = { overdue: "Terlambat", today: "Hari ini", soon: "Segera", later: "Berjalan" };

interface Props {
  debts: Debt[];
  payments: DebtPayment[];
  today: string;
  onAdd: () => void;
  onEdit: (d: Debt) => void;
  onPay: (d: Debt) => void;
  onDelete: (d: Debt) => void;
  onDeletePayment: (p: DebtPayment) => void;
}

export const debtGroupLabel = (d: Pick<Debt, "direction" | "person">) =>
  d.direction === "owe" ? `Hutang ke ${d.person}` : `Piutang dari ${d.person}`;

export function DebtPage(p: Props) {
  const by = paymentsByDebt(p.payments);
  const totals = debtTotals(p.debts, p.payments, p.today);
  const progressOf = (d: Debt) => debtProgress(d, by.get(d.id) ?? [], p.today);

  const open = p.debts.filter(d => !progressOf(d).settled);
  const settled = p.debts.filter(d => progressOf(d).settled).sort((a, b) => a.person.localeCompare(b.person, "id"));
  const openOf = (dir: DebtDirection) => sortOpenDebts(open.filter(d => d.direction === dir));

  function renderRow(d: Debt) {
    const pr = progressOf(d);
    const history = by.get(d.id) ?? [];
    const state = pr.due?.state;
    const tone = pr.settled ? "ok" : state ? PILL[state] : "info";
    return (
      <div className={`panel budget-row ${pr.settled ? "paused" : ""}`} key={d.id} role="group" aria-label={debtGroupLabel(d)}>
        <div className="budget-head">
          <strong>{d.person}</strong>
          <span className={`status-pill ${pr.settled ? "ok" : tone}`}>{pr.settled ? "Lunas" : state ? PILL_LABEL[state] : "Berjalan"}</span>
          <span className="budget-actions">
            <button className="icon-button" title="Ubah" aria-label={`Ubah ${debtGroupLabel(d)}`} onClick={() => p.onEdit(d)}><Pencil size={16} /></button>
            <button className="icon-button danger" title="Hapus" aria-label={`Hapus ${debtGroupLabel(d)}`} onClick={() => p.onDelete(d)}><Trash2 size={16} /></button>
          </span>
        </div>
        <div className={`budget-bar ${tone}`} role="progressbar" aria-label={`Progres ${debtGroupLabel(d)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pr.percent}>
          <span style={{ width: `${pr.percent}%` }} />
        </div>
        <div className="budget-meta">
          <span>{money(pr.paid)} dari {money(d.principal)} · {pr.percent}%</span>
          <span>{pr.settled ? "Lunas" : `Sisa ${money(pr.remaining)}`}</span>
        </div>
        <div className="budget-meta">
          <span>Mulai {formatDateKey(d.startDate)}</span>
          {d.dueDate && !pr.settled && pr.due && (
            <span className={pr.due.state === "overdue" ? "negative" : ""}>{describeDue(pr.due)} · {formatDateKey(d.dueDate)}</span>
          )}
          {d.dueDate && pr.settled && <span>Jatuh tempo {formatDateKey(d.dueDate)}</span>}
        </div>
        {d.note && <div className="budget-meta"><span>{d.note}</span></div>}
        {history.length > 0 && (
          <details className="debt-history">
            <summary>Riwayat pembayaran ({history.length})</summary>
            <ul>
              {history.map(h => (
                <li key={h.id}>
                  <span>{formatDateKey(h.date)}{h.note ? ` · ${h.note}` : ""}</span>
                  <b>{money(h.amount)}</b>
                  <button className="icon-button danger" title="Hapus pembayaran" aria-label={`Hapus pembayaran ${formatDateKey(h.date)} dari ${debtGroupLabel(d)}`} onClick={() => p.onDeletePayment(h)}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          </details>
        )}
        {!pr.settled && (
          <div className="bill-actions">
            <button className="primary-button small" aria-label={`Catat pembayaran ${debtGroupLabel(d)}`} onClick={() => p.onPay(d)}>
              {d.direction === "owe" ? "Bayar" : "Terima"}
            </button>
          </div>
        )}
      </div>
    );
  }

  const section = (dir: DebtDirection, empty: string) => {
    const list = openOf(dir);
    return (
      <>
        <h3 className="section-sub">{DIRECTION_LABEL[dir]} ({list.length})</h3>
        {list.length === 0 ? <div className="panel"><Empty text={empty} /></div> : <div className="budget-list">{list.map(renderRow)}</div>}
      </>
    );
  };

  return (
    <section className="content">
      <div className="section-heading">
        <div><h2>Hutang & piutang</h2><p>Catatan terpisah dari saldo rekening. Mencatat atau membayar di sini tidak mengubah saldo.</p></div>
        <button className="primary-button" onClick={p.onAdd}><Plus size={17} /> Catat hutang</button>
      </div>

      <div className="summary-grid three">
        <div className="summary-card"><div className="card-top"><span>Sisa hutang saya</span></div><strong className={totals.oweRemaining ? "negative" : ""}>{money(totals.oweRemaining)}</strong><small>Yang masih harus saya bayar</small></div>
        <div className="summary-card"><div className="card-top"><span>Sisa piutang saya</span></div><strong className={totals.lentRemaining ? "positive" : ""}>{money(totals.lentRemaining)}</strong><small>Yang masih harus dibayar ke saya</small></div>
        <div className="summary-card"><div className="card-top"><span>Perlu perhatian</span></div><strong className={totals.overdue ? "negative" : ""}>{totals.attention}</strong><small>{totals.overdue} terlambat · sisanya jatuh tempo ≤ 7 hari</small></div>
      </div>

      {p.debts.length === 0 ? (
        <div className="panel"><Empty text="Belum ada catatan. Catat hutang saya (misalnya pinjaman ke teman) atau piutang saya (uang yang saya pinjamkan)." /></div>
      ) : (
        <>
          {section("owe", "Tidak ada hutang yang belum lunas.")}
          {section("lent", "Tidak ada piutang yang belum lunas.")}
          {settled.length > 0 && (
            <>
              <h3 className="section-sub">Lunas ({settled.length})</h3>
              <div className="budget-list">{settled.map(renderRow)}</div>
            </>
          )}
        </>
      )}

      <p className="muted small-text savings-note">
        Sisa dan status lunas dihitung dari total pembayaran, jadi tidak bisa selisih. Catatan ini tidak membuat transaksi: kalau uangnya memang keluar atau
        masuk lewat rekening, catat juga di halaman Transaksi.
      </p>
    </section>
  );
}

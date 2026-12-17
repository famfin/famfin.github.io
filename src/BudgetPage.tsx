import { Pencil, Plus, Trash2, Copy } from "lucide-react";
import { MonthSwitch } from "./components";
import { formatRupiah } from "./db";
import { BUDGET_STATUS_LABEL as STATUS_LABEL, monthLabel, shiftMonth, type BudgetRow, type BudgetSummary } from "./budgetRules";

const money = formatRupiah;

interface Props {
  month: string;
  isCurrentMonth: boolean;
  summary: BudgetSummary;
  rollover: boolean;
  onToggleRollover: (on: boolean) => void;
  /** Ada anggaran di bulan sebelumnya yang belum ada di bulan ini */
  copyableCount: number;
  canAdd: boolean;
  onShiftMonth: (delta: number) => void;
  onGoCurrent: () => void;
  onAdd: () => void;
  onEdit: (row: BudgetRow) => void;
  onRemove: (row: BudgetRow) => void;
  onSetUnbudgeted: (categoryId: string) => void;
  onCopyPrevious: () => void;
}

export function BudgetPage(p: Props) {
  const { summary: s } = p;
  const totalPercent = s.totalLimit > 0 ? Math.round((s.totalActual / s.totalLimit) * 100) : 0;
  const prevLabel = monthLabel(shiftMonth(p.month, -1));

  return (
    <section className="content stack">
      <div className="section-heading">
        <div><h2>Anggaran bulanan</h2><p>Batas vs realisasi per kategori.</p></div>
        <div className="heading-actions">
          {p.copyableCount > 0 && (
            <button className="secondary-button" onClick={p.onCopyPrevious}><Copy size={15} /> Salin dari {prevLabel}</button>
          )}
          <button className="primary-button" disabled={!p.canAdd} onClick={p.onAdd}><Plus size={17} /> Tambah anggaran</button>
        </div>
      </div>

      <div className="budget-toolbar">
        <MonthSwitch month={p.month} isCurrentMonth={p.isCurrentMonth} onShift={p.onShiftMonth} onGoCurrent={p.onGoCurrent} />
        <label className="toggle-pill">
          <input type="checkbox" checked={p.rollover} onChange={e => p.onToggleRollover(e.target.checked)} />
          <span>Rollover sisa bulan lalu</span>
        </label>
      </div>

      <div className="summary-grid">
        <div className="summary-card"><div className="card-top"><span>Total anggaran</span></div><strong>{money(s.totalLimit)}</strong><small>{s.rows.length} kategori</small></div>
        <div className="summary-card"><div className="card-top"><span>Terpakai</span></div><strong>{money(s.totalActual)}</strong><small>{totalPercent}% dari anggaran</small></div>
        <div className="summary-card">
          <div className="card-top"><span>{s.totalRemaining < 0 ? "Melebihi" : "Sisa"}</span></div>
          <strong className={s.totalRemaining < 0 ? "negative" : ""}>{money(Math.abs(s.totalRemaining))}</strong>
          <small>{s.totalRemaining < 0 ? "Total melebihi anggaran" : "Masih bisa dipakai"}</small>
        </div>
        <div className="summary-card"><div className="card-top"><span>Di luar anggaran</span></div><strong>{money(s.unbudgetedTotal)}</strong><small>Kategori tanpa anggaran</small></div>
      </div>

      {s.rows.length === 0 ? (
        <div className="panel">
          <div className="empty-state">
            <p>Belum ada anggaran untuk {monthLabel(p.month)}.</p>
            {p.copyableCount > 0 && <button className="secondary-button" onClick={p.onCopyPrevious}><Copy size={15} /> Salin dari {prevLabel}</button>}
          </div>
        </div>
      ) : (
        <div className="budget-list">
          {s.rows.map(r => {
            const barWidth = Math.min(100, Math.max(0, r.percent));
            return (
              <div className="panel budget-row" key={r.itemId} role="group" aria-label={`Anggaran ${r.categoryName}`}>
                <div className="budget-head">
                  <strong>{r.categoryName}</strong>
                  <span className={`status-pill ${r.status}`}>{STATUS_LABEL[r.status]}</span>
                  <span className="budget-actions">
                    <button className="icon-button" title="Ubah batas" aria-label={`Ubah anggaran ${r.categoryName}`} onClick={() => p.onEdit(r)}><Pencil size={16} /></button>
                    <button className="icon-button danger" title="Hapus anggaran" aria-label={`Hapus anggaran ${r.categoryName}`} onClick={() => p.onRemove(r)}><Trash2 size={16} /></button>
                  </span>
                </div>
                <div className={`budget-bar ${r.status}`} role="progressbar" aria-label={`Pemakaian ${r.categoryName}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={barWidth}>
                  <span style={{ width: `${barWidth}%` }} />
                </div>
                <div className="budget-meta">
                  <span>{money(r.actual)} dari {money(r.limit)} · {r.percent}%</span>
                  <span className={r.remaining < 0 ? "negative" : ""}>{r.remaining >= 0 ? `Sisa ${money(r.remaining)}` : `Lebih ${money(-r.remaining)}`}</span>
                </div>
                {r.rollover !== 0 && (
                  <div className="budget-meta">
                    <span className="muted">
                      Batas dasar {money(r.baseLimit)} · {r.rollover > 0 ? `rollover +${money(r.rollover)}` : `defisit lalu −${money(-r.rollover)}`}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {s.unbudgeted.length > 0 && (
        <div className="panel unbudgeted">
          <div className="panel-heading"><div><h3>Pengeluaran di luar anggaran</h3><p>Ada pengeluaran bulan ini, belum ada batas</p></div></div>
          {s.unbudgeted.map(u => (
            <div className="account-row" key={u.categoryId}>
              <div className="account-info"><strong>{u.categoryName}</strong></div>
              <b>{money(u.actual)}</b>
              <button className="secondary-button small" aria-label={`Atur anggaran ${u.categoryName}`} onClick={() => p.onSetUnbudgeted(u.categoryId)}>Atur anggaran</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

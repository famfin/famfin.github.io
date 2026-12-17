import { Pencil, Plus, Trash2, RotateCcw, CheckCheck } from "lucide-react";
import { formatRupiah, type Account, type SavingsGoal } from "./db";
import { goalProgress } from "./savingsRules";
import { formatDateKey } from "./RecurringPage";
import { Empty } from "./components";

const money = formatRupiah;

interface Props {
  goals: SavingsGoal[];
  accounts: Account[];
  /** saldo per rekening (transaksi di sampah tidak dihitung) */
  balances: Map<string, number>;
  today: string;
  onAdd: () => void;
  onEdit: (g: SavingsGoal) => void;
  onDeposit: (g: SavingsGoal) => void;
  onWithdraw: (g: SavingsGoal) => void;
  onDone: (g: SavingsGoal) => void;
  onReopen: (g: SavingsGoal) => void;
  onDelete: (g: SavingsGoal) => void;
}

export function SavingsPage(p: Props) {
  const active = p.goals.filter(g => g.status === "active")
    .sort((a, b) => (a.targetDate ?? "9999-99-99").localeCompare(b.targetDate ?? "9999-99-99") || a.name.localeCompare(b.name, "id"));
  const done = p.goals.filter(g => g.status === "done").sort((a, b) => a.name.localeCompare(b.name, "id"));
  const accountName = (id: string) => p.accounts.find(a => a.id === id)?.name ?? "—";
  const progress = (g: SavingsGoal) => goalProgress(g, p.balances.get(g.accountId) ?? 0, p.today);

  const totalTarget = active.reduce((s, g) => s + g.targetAmount, 0);
  const totalSaved = active.reduce((s, g) => s + progress(g).saved, 0);
  const totalPercent = totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 100) : 0;

  return (
    <section className="content stack">
      <div className="section-heading">
        <div><h2>Tabungan</h2><p>Progres dihitung dari saldo rekening terhubung.</p></div>
        <button className="primary-button" onClick={p.onAdd}><Plus size={17} /> Tambah target</button>
      </div>

      <div className="summary-grid three">
        <div className="summary-card"><div className="card-top"><span>Total target</span></div><strong>{money(totalTarget)}</strong><small>{active.length} target aktif</small></div>
        <div className="summary-card"><div className="card-top"><span>Terkumpul</span></div><strong>{money(totalSaved)}</strong><small>Saldo rekening target</small></div>
        <div className="summary-card"><div className="card-top"><span>Progres</span></div><strong>{totalPercent}%</strong><small>Dari seluruh target aktif</small></div>
      </div>

      {active.length === 0 ? (
        <div className="panel"><Empty text="Belum ada target tabungan. Buat target (misalnya Dana darurat), lalu setor lewat tombol Setor." /></div>
      ) : (
        <div className="budget-list">
          {active.map(g => {
            const pr = progress(g);
            const tone = pr.reached ? "ok" : pr.overdue ? "over" : "info";
            return (
              <div className="panel budget-row" key={g.id} role="group" aria-label={`Target ${g.name}`}>
                <div className="budget-head">
                  <strong>{g.name}</strong>
                  <span className={`status-pill ${tone}`}>{pr.reached ? "Tercapai" : pr.overdue ? "Lewat target" : "Berjalan"}</span>
                  <span className="budget-actions">
                    <button className="icon-button" title="Ubah target" aria-label={`Ubah target ${g.name}`} onClick={() => p.onEdit(g)}><Pencil size={16} /></button>
                    <button className="icon-button danger" title="Hapus target" aria-label={`Hapus target ${g.name}`} onClick={() => p.onDelete(g)}><Trash2 size={16} /></button>
                  </span>
                </div>
                <div className={`budget-bar ${tone}`} role="progressbar" aria-label={`Progres ${g.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pr.percent)}>
                  <span style={{ width: `${Math.min(100, pr.percent)}%` }} />
                </div>
                <div className="budget-meta">
                  <span>{money(pr.saved)} dari {money(g.targetAmount)} · {pr.percent}%</span>
                  <span>{pr.reached ? "Target tercapai" : `Sisa ${money(pr.remaining)}`}</span>
                </div>
                <div className="budget-meta">
                  <span>Rekening: {accountName(g.accountId)}</span>
                  {g.targetDate && <span className={pr.overdue ? "negative" : ""}>Target {formatDateKey(g.targetDate)}</span>}
                </div>
                {pr.perMonth !== null && pr.monthsLeft !== null && (
                  <div className="budget-meta"><span>Perlu sekitar {money(pr.perMonth)} per bulan ({pr.monthsLeft} bulan lagi)</span></div>
                )}
                {pr.overdue && <div className="budget-meta"><span className="negative">Tanggal target sudah lewat, target belum tercapai.</span></div>}
                <div className="bill-actions">
                  <button className="primary-button small" aria-label={`Setor ke ${g.name}`} onClick={() => p.onDeposit(g)}>Setor</button>
                  <button className="secondary-button small" aria-label={`Tarik dari ${g.name}`} disabled={pr.saved <= 0} title={pr.saved <= 0 ? "Saldo masih nol" : undefined} onClick={() => p.onWithdraw(g)}>Tarik</button>
                  <button className="secondary-button small" aria-label={`Selesaikan ${g.name}`} onClick={() => p.onDone(g)}><CheckCheck size={13} /> Tandai selesai</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {done.length > 0 && (
        <>
          <h3 className="section-sub">Target selesai ({done.length})</h3>
          <div className="budget-list">
            {done.map(g => (
              <div className="panel budget-row paused" key={g.id} role="group" aria-label={`Target selesai ${g.name}`}>
                <div className="budget-head">
                  <strong>{g.name}</strong>
                  <span className="status-pill paused">Selesai</span>
                  <span className="budget-actions">
                    <button className="icon-button danger" title="Hapus target" aria-label={`Hapus target ${g.name}`} onClick={() => p.onDelete(g)}><Trash2 size={16} /></button>
                  </span>
                </div>
                <div className="budget-meta"><span>Target {money(g.targetAmount)} · Rekening: {accountName(g.accountId)}</span></div>
                <div className="bill-actions">
                  <button className="secondary-button small" aria-label={`Buka kembali ${g.name}`} onClick={() => p.onReopen(g)}><RotateCcw size={13} /> Buka kembali</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <p className="muted small-text savings-note">
        Progres selalu sama dengan saldo rekening. Setoran dan penarikan dicatat sebagai transfer, jadi total saldo tidak berubah.
      </p>
    </section>
  );
}

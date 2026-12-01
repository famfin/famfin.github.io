import { Pencil, Plus, Trash2, Pause, Play, SkipForward } from "lucide-react";
import { formatRupiah, type Account, type Category, type RecurringRule } from "./db";
import { FREQUENCY_LABEL, billStatus, describeDue, parseDateKey, upcomingBills, type DueState } from "./recurringRules";
import { Empty } from "./components";

const money = formatRupiah;
const dateFmt = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium" });
export const formatDateKey = (key: string) => dateFmt.format(parseDateKey(key));

const PILL: Record<DueState, string> = { overdue: "over", today: "warn", soon: "warn", later: "ok" };
const PILL_LABEL: Record<DueState, string> = { overdue: "Terlambat", today: "Hari ini", soon: "Segera", later: "Terjadwal" };

interface Props {
  rules: RecurringRule[];
  categories: Category[];
  accounts: Account[];
  today: string;
  onAdd: () => void;
  onEdit: (r: RecurringRule) => void;
  onPay: (r: RecurringRule) => void;
  onSkip: (r: RecurringRule) => void;
  onToggle: (r: RecurringRule) => void;
  onDelete: (r: RecurringRule) => void;
}

export function RecurringPage(p: Props) {
  const sorted = [...p.rules].sort((a, b) =>
    Number(b.isActive) - Number(a.isActive) || a.nextDueDate.localeCompare(b.nextDueDate) || a.name.localeCompare(b.name, "id"));
  const upcoming = upcomingBills(p.rules, p.today);
  const overdue = upcoming.filter(b => b.status.state === "overdue");
  const soon = upcoming.filter(b => b.status.state !== "overdue");
  const sum = (list: typeof upcoming) => list.reduce((s, b) => s + b.rule.amount, 0);

  return (
    <section className="content">
      <div className="section-heading">
        <div><h2>Tagihan rutin</h2><p>Jadwal pembayaran berulang. Saldo baru berubah setelah kamu menekan Bayar.</p></div>
        <button className="primary-button" onClick={p.onAdd}><Plus size={17} /> Tambah tagihan</button>
      </div>

      <div className="summary-grid two">
        <div className="summary-card"><div className="card-top"><span>Terlambat</span></div><strong className={overdue.length ? "negative" : ""}>{money(sum(overdue))}</strong><small>{overdue.length} tagihan</small></div>
        <div className="summary-card"><div className="card-top"><span>7 hari ke depan</span></div><strong>{money(sum(soon))}</strong><small>{soon.length} tagihan (termasuk hari ini)</small></div>
      </div>

      {sorted.length === 0 ? (
        <div className="panel"><Empty text="Belum ada tagihan rutin. Tambahkan listrik, internet, kontrakan, cicilan, atau tagihan berulang lainnya." /></div>
      ) : (
        <div className="budget-list">
          {sorted.map(r => {
            const status = billStatus(r.nextDueDate, p.today);
            const category = p.categories.find(c => c.id === r.categoryId)?.name ?? "—";
            const account = p.accounts.find(a => a.id === r.accountId)?.name ?? "—";
            return (
              <div className={`panel bill-row ${r.isActive ? "" : "paused"}`} key={r.id} role="group" aria-label={`Tagihan ${r.name}`}>
                <div className="budget-head">
                  <strong>{r.name}</strong>
                  {r.isActive
                    ? <span className={`status-pill ${PILL[status.state]}`}>{PILL_LABEL[status.state]}</span>
                    : <span className="status-pill paused">Dijeda</span>}
                  <span className="budget-actions">
                    <button className="icon-button" title="Ubah tagihan" aria-label={`Ubah tagihan ${r.name}`} onClick={() => p.onEdit(r)}><Pencil size={16} /></button>
                    <button className="icon-button" title={r.isActive ? "Jeda" : "Aktifkan"} aria-label={`${r.isActive ? "Jeda" : "Aktifkan"} ${r.name}`} onClick={() => p.onToggle(r)}>{r.isActive ? <Pause size={16} /> : <Play size={16} />}</button>
                    <button className="icon-button danger" title="Hapus tagihan" aria-label={`Hapus tagihan ${r.name}`} onClick={() => p.onDelete(r)}><Trash2 size={16} /></button>
                  </span>
                </div>
                <div className="budget-meta">
                  <span>{money(r.amount)} · {FREQUENCY_LABEL[r.frequency]} · {category} · {account}</span>
                </div>
                <div className="budget-meta">
                  <span className={r.isActive && status.state === "overdue" ? "negative" : ""}>
                    Jatuh tempo {formatDateKey(r.nextDueDate)}{r.isActive ? ` · ${describeDue(status)}` : ""}
                  </span>
                  <span>{r.lastPaidAt ? `Terakhir dibayar ${formatDateKey(r.lastPaidAt)}` : "Belum pernah dibayar"}</span>
                </div>
                {r.isActive && (
                  <div className="bill-actions">
                    <button className="primary-button small" aria-label={`Bayar ${r.name}`} onClick={() => p.onPay(r)}>Bayar</button>
                    <button className="secondary-button small" aria-label={`Lewati ${r.name}`} onClick={() => p.onSkip(r)}><SkipForward size={13} /> Lewati</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

import { ArrowLeftRight, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Empty, TransactionRow } from "./components";
import { formatRupiah, type Account, type Category, type Transaction, type calculateBalances } from "./db";
import { ACCOUNT_TYPE_LABEL } from "./accountRules";
import { BUDGET_STATUS_LABEL, type BudgetRow } from "./budgetRules";
import { describeDue, type upcomingBills } from "./recurringRules";
import { formatDateKey } from "./RecurringPage";
import type { RecurringRule } from "./db";

const money = formatRupiah;
const MAX_ALERTS = 5;

interface Props {
  totalBalance: number;
  income: number;
  expense: number;
  /** "bulan ini" atau "periode ini" */
  periodWord: string;
  activeBalances: ReturnType<typeof calculateBalances>;
  upcoming: ReturnType<typeof upcomingBills>;
  /** Anggaran periode berjalan yang hampir habis / melebihi (urut paling mendesak dulu) */
  alerts: BudgetRow[];
  live: Transaction[];
  accounts: Account[];
  categories: Category[];
  onNavigate: (page: "bills" | "accounts" | "transactions" | "budgets") => void;
  onPay: (rule: RecurringRule) => void;
}

export function DashboardPage({ totalBalance, income, expense, periodWord, activeBalances, upcoming, alerts, live, accounts, categories, onNavigate, onPay }: Props) {
  return (
    <section className="content">
      <div className="welcome-row">
        <div><h2>Ringkasan keuangan</h2><p>Kondisi keuanganmu sekilas.</p></div>
        <span className="date-chip">{new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date())}</span>
      </div>
      <div className="summary-grid">
        <div className="summary-card balance-card"><div className="card-top"><span>Total saldo</span><Wallet size={19} /></div><strong>{money(totalBalance)}</strong><small>Gabungan rekening aktif</small></div>
        <div className="summary-card"><div className="card-top"><span>Pemasukan {periodWord}</span><span className="metric-icon income"><TrendingUp size={18} /></span></div><strong>{money(income)}</strong><small className="positive">Uang masuk</small></div>
        <div className="summary-card"><div className="card-top"><span>Pengeluaran {periodWord}</span><span className="metric-icon expense"><TrendingDown size={18} /></span></div><strong>{money(expense)}</strong><small className="negative">Uang keluar</small></div>
        <div className="summary-card"><div className="card-top"><span>Selisih {periodWord}</span><span className="metric-icon neutral"><ArrowLeftRight size={18} /></span></div><strong>{money(income - expense)}</strong><small>Net cash flow</small></div>
      </div>
      {alerts.length > 0 && (
        <div className="panel budget-alert" role="region" aria-label="Anggaran perlu perhatian">
          <div className="panel-heading">
            <div><h3>Anggaran perlu perhatian</h3><p>{alerts.length} kategori hampir habis atau melebihi batas {periodWord}</p></div>
            <button className="text-button" onClick={() => onNavigate("budgets")}>Lihat anggaran</button>
          </div>
          {alerts.slice(0, MAX_ALERTS).map(r => (
            <div className="account-row" key={r.itemId}>
              <div className="account-info">
                <strong>{r.categoryName}</strong>
                <small className={r.status === "over" ? "negative" : ""}>
                  {money(r.actual)} dari {money(r.limit)} · {r.percent}% · {r.status === "over" ? `lebih ${money(-r.remaining)}` : `sisa ${money(r.remaining)}`}
                </small>
              </div>
              <span className={`status-pill ${r.status}`}>{BUDGET_STATUS_LABEL[r.status]}</span>
            </div>
          ))}
          {alerts.length > MAX_ALERTS && <small className="panel-more">+{alerts.length - MAX_ALERTS} lagi di halaman Anggaran</small>}
        </div>
      )}
      {upcoming.length > 0 && (
        <div className="panel upcoming">
          <div className="panel-heading"><div><h3>Tagihan mendatang</h3><p>Terlambat atau jatuh tempo dalam 7 hari</p></div><button className="text-button" onClick={() => onNavigate("bills")}>Lihat semua</button></div>
          {upcoming.slice(0, 5).map(({ rule, status }) => (
            <div className="account-row" key={rule.id}>
              <div className="account-info"><strong>{rule.name}</strong><small className={status.state === "overdue" ? "negative" : ""}>{describeDue(status)} · {formatDateKey(rule.nextDueDate)}</small></div>
              <b>{money(rule.amount)}</b>
              <button className="primary-button small" aria-label={`Bayar ${rule.name}`} onClick={() => onPay(rule)}>Bayar</button>
            </div>
          ))}
        </div>
      )}
      <div className="two-column">
        <div className="panel">
          <div className="panel-heading"><div><h3>Saldo rekening</h3><p>Saldo tiap rekening</p></div><button className="text-button" onClick={() => onNavigate("accounts")}>Lihat semua</button></div>
          {activeBalances.length === 0 ? <Empty text="Belum ada rekening aktif." /> : activeBalances.map(a => (
            <div className="account-row" key={a.id}>
              <div className="account-avatar"><Wallet size={18} /></div>
              <div className="account-info"><strong>{a.name}</strong><small>{ACCOUNT_TYPE_LABEL[a.type]}</small></div>
              <b>{money(a.balance)}</b>
            </div>
          ))}
        </div>
        <div className="panel">
          <div className="panel-heading"><div><h3>Transaksi terbaru</h3><p>Aktivitas keuangan terakhir</p></div><button className="text-button" onClick={() => onNavigate("transactions")}>Lihat semua</button></div>
          {live.length === 0
            ? <Empty text="Belum ada transaksi. Mulai catat pemasukan atau pengeluaran." />
            : live.slice(0, 5).map(t => <TransactionRow key={t.id} tx={t} accounts={accounts} categories={categories} />)}
        </div>
      </div>
    </section>
  );
}

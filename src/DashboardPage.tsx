import { ArrowLeftRight, TrendingDown, TrendingUp, Wallet } from "lucide-react";
import { Empty, TransactionRow, displayMoney } from "./components";
import { formatRupiah, type Account, type Category, type Debt, type RecurringRule, type Transaction, type calculateBalances } from "./db";
import { ACCOUNT_TYPE_LABEL } from "./accountRules";
import { BUDGET_STATUS_LABEL, type BudgetRow } from "./budgetRules";
import type { DebtProgress, DebtTotals } from "./debtRules";
import { describeDue, type upcomingBills } from "./recurringRules";
import { formatDateKey } from "./RecurringPage";
import { debtGroupLabel } from "./DebtPage";

const money = formatRupiah;
const MAX_ALERTS = 5;

interface Props {
  totalBalance: number;
  income: number;
  expense: number;
  hideBalances: boolean;
  /** "bulan ini" atau "periode ini" */
  periodWord: string;
  activeBalances: ReturnType<typeof calculateBalances>;
  upcoming: ReturnType<typeof upcomingBills>;
  /** Anggaran periode berjalan yang hampir habis / melebihi (urut paling mendesak dulu) */
  alerts: BudgetRow[];
  debtAttention: { debt: Debt; progress: DebtProgress }[];
  /** Total sisa hutang/piutang yang belum lunas; panel ringkasan tampil kalau salah satunya > 0 */
  debtTotals?: DebtTotals;
  live: Transaction[];
  accounts: Account[];
  categories: Category[];
  onNavigate: (page: "bills" | "accounts" | "transactions" | "budgets" | "debts") => void;
  onPay: (rule: RecurringRule) => void;
  onPayDebt: (debt: Debt) => void;
  onEditTransaction: (id: string) => void;
  onSelectAccount: (accountId: string) => void;
}

export function DashboardPage({
  totalBalance, income, expense, hideBalances, periodWord, activeBalances, upcoming, alerts, debtAttention, debtTotals,
  live, accounts, categories, onNavigate, onPay, onPayDebt, onEditTransaction, onSelectAccount
}: Props) {
  const showMoney = (n: number) => displayMoney(n, hideBalances);

  return (
    <section className="content">
      <div className="welcome-row">
        <div><h2>Ringkasan keuangan</h2><p>Kondisi keuanganmu sekilas.</p></div>
        <span className="date-chip">{new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(new Date())}</span>
      </div>
      <div className="summary-grid">
        <div className="summary-card balance-card"><div className="card-top"><span>Total saldo</span><Wallet size={19} /></div><strong>{showMoney(totalBalance)}</strong><small>Gabungan rekening aktif</small></div>
        <div className="summary-card"><div className="card-top"><span>Pemasukan {periodWord}</span><span className="metric-icon income"><TrendingUp size={18} /></span></div><strong>{showMoney(income)}</strong><small className="positive">Uang masuk</small></div>
        <div className="summary-card"><div className="card-top"><span>Pengeluaran {periodWord}</span><span className="metric-icon expense"><TrendingDown size={18} /></span></div><strong>{showMoney(expense)}</strong><small className="negative">Uang keluar</small></div>
        <div className="summary-card"><div className="card-top"><span>Selisih {periodWord}</span><span className="metric-icon neutral"><ArrowLeftRight size={18} /></span></div><strong>{showMoney(income - expense)}</strong><small>Net cash flow</small></div>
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
              <b>{showMoney(rule.amount)}</b>
              <button className="primary-button small" aria-label={`Bayar ${rule.name}`} onClick={() => onPay(rule)}>Bayar</button>
            </div>
          ))}
        </div>
      )}
      {debtTotals && (debtTotals.oweRemaining > 0 || debtTotals.lentRemaining > 0) && (
        <div className="panel upcoming" role="region" aria-label="Ringkasan hutang & piutang">
          <div className="panel-heading"><div><h3>Hutang & piutang</h3><p>Sisa yang belum lunas</p></div></div>
          <div className="account-row">
            <div className="account-info"><strong>Hutang saya</strong></div>
            <b>{showMoney(debtTotals.oweRemaining)}</b>
          </div>
          <div className="account-row">
            <div className="account-info"><strong>Piutang saya</strong></div>
            <b>{showMoney(debtTotals.lentRemaining)}</b>
          </div>
        </div>
      )}
      {debtAttention.length > 0 && (
        <div className="panel upcoming" role="region" aria-label="Hutang & piutang perlu perhatian">
          <div className="panel-heading"><div><h3>Hutang & piutang jatuh tempo</h3><p>Terlambat atau jatuh tempo dalam 7 hari</p></div><button className="text-button" onClick={() => onNavigate("debts")}>Lihat semua</button></div>
          {debtAttention.slice(0, 5).map(({ debt, progress }) => (
            <div className="account-row" key={debt.id}>
              <div className="account-info">
                <strong>{debtGroupLabel(debt)}</strong>
                <small className={progress.due?.state === "overdue" ? "negative" : ""}>
                  {progress.due ? describeDue(progress.due) : ""} · {debt.dueDate ? formatDateKey(debt.dueDate) : ""}
                </small>
              </div>
              <b>{showMoney(progress.remaining)}</b>
              <button className="primary-button small" aria-label={`Catat pembayaran ${debtGroupLabel(debt)}`} onClick={() => onPayDebt(debt)}>
                {debt.direction === "owe" ? "Bayar" : "Terima"}
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="two-column">
        <div className="panel">
          <div className="panel-heading"><div><h3>Saldo rekening</h3><p>Ketuk rekening untuk filter transaksi</p></div><button className="text-button" onClick={() => onNavigate("accounts")}>Lihat semua</button></div>
          {activeBalances.length === 0 ? <Empty text="Belum ada rekening aktif." /> : activeBalances.map(a => (
            <button type="button" className="account-row interactive" key={a.id} aria-label={`Filter transaksi rekening ${a.name}`} onClick={() => onSelectAccount(a.id)}>
              <div className="account-avatar"><Wallet size={18} /></div>
              <div className="account-info"><strong>{a.name}</strong><small>{ACCOUNT_TYPE_LABEL[a.type]}</small></div>
              <b>{showMoney(a.balance)}</b>
            </button>
          ))}
        </div>
        <div className="panel">
          <div className="panel-heading"><div><h3>Transaksi terbaru</h3><p>Ketuk baris untuk langsung edit</p></div><button className="text-button" onClick={() => onNavigate("transactions")}>Lihat semua</button></div>
          {live.length === 0
            ? <Empty text="Belum ada transaksi. Mulai catat pemasukan atau pengeluaran." />
            : live.slice(0, 5).map(t => <TransactionRow key={t.id} tx={t} accounts={accounts} categories={categories} hideAmount={hideBalances} onEdit={onEditTransaction} />)}
        </div>
      </div>
    </section>
  );
}

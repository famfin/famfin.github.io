import { formatRupiah } from "./db";
import { monthLabel, monthLabelShort, shiftMonth } from "./budgetRules";
import { changePercent, savingsRate, type CategorySlice, type MonthTotals } from "./reportRules";
import { Empty, MonthSwitch } from "./components";

const money = formatRupiah;

interface Props {
  month: string;
  isCurrentMonth: boolean;
  totals: MonthTotals;
  previous: MonthTotals;
  trend: MonthTotals[];
  breakdown: { slices: CategorySlice[]; total: number };
  hasAnyData: boolean;
  onShiftMonth: (delta: number) => void;
  onGoCurrent: () => void;
}

export function ReportPage(p: Props) {
  const { totals: t } = p;
  const rate = savingsRate(t.income, t.net);
  // Bulan berjalan belum selesai, jadi dibandingkan dengan bulan penuh akan menyesatkan: perbandingan hanya untuk bulan yang sudah lewat.
  const expenseChange = p.isCurrentMonth ? null : changePercent(t.expense, p.previous.expense);
  const trendMax = Math.max(1, ...p.trend.flatMap(m => [m.income, m.expense]));

  return (
    <section className="content">
      <div className="section-heading">
        <div><h2>Laporan</h2><p>Arus kas dan pengeluaran per kategori.</p></div>
      </div>

      <MonthSwitch month={p.month} isCurrentMonth={p.isCurrentMonth} onShift={p.onShiftMonth} onGoCurrent={p.onGoCurrent} />
      {p.isCurrentMonth && <p className="muted small-text month-note">Bulan berjalan: angka belum final.</p>}

      {!p.hasAnyData ? (
        <div className="panel"><Empty text="Belum ada transaksi. Laporan akan terisi setelah kamu mencatat pemasukan dan pengeluaran." /></div>
      ) : (
        <>
          <div className="summary-grid">
            <div className="summary-card"><div className="card-top"><span>Pemasukan</span></div><strong>{money(t.income)}</strong><small className="positive">Uang masuk</small></div>
            <div className="summary-card">
              <div className="card-top"><span>Pengeluaran</span></div><strong>{money(t.expense)}</strong>
              <small className="negative">
                {expenseChange === null ? "Uang keluar" : expenseChange === 0 ? `Sama dengan ${monthLabel(shiftMonth(p.month, -1))}` : `${expenseChange > 0 ? "Naik" : "Turun"} ${Math.abs(expenseChange)}% dibanding ${monthLabel(shiftMonth(p.month, -1))}`}
              </small>
            </div>
            <div className="summary-card">
              <div className="card-top"><span>{t.net < 0 ? "Defisit" : "Surplus"}</span></div>
              <strong className={t.net < 0 ? "negative" : ""}>{money(Math.abs(t.net))}</strong>
              <small>Pemasukan dikurangi pengeluaran</small>
            </div>
            <div className="summary-card">
              <div className="card-top"><span>Sisa dari pemasukan</span></div>
              <strong className={rate !== null && rate < 0 ? "negative" : ""}>{rate === null ? "—" : `${rate}%`}</strong>
              <small>{rate === null ? "Belum ada pemasukan" : "Bagian pemasukan yang tidak terpakai"}</small>
            </div>
          </div>

          <div className="two-column report-columns">
            <div className="panel">
              <div className="panel-heading"><div><h3>Tren 6 bulan</h3><p>Pemasukan dan pengeluaran per bulan</p></div></div>
              <div className="trend-legend" aria-hidden="true"><span><i className="dot in" /> Masuk</span><span><i className="dot out" /> Keluar</span></div>
              {p.trend.map(m => (
                <div className={`trend-row ${m.month === p.month ? "selected" : ""}`} key={m.month} role="group" aria-label={`Tren ${monthLabelShort(m.month)}`}>
                  <div className="trend-label">{monthLabelShort(m.month)}</div>
                  <div className="trend-bars" aria-hidden="true">
                    <div className="bar in" style={{ width: `${(m.income / trendMax) * 100}%` }} />
                    <div className="bar out" style={{ width: `${(m.expense / trendMax) * 100}%` }} />
                  </div>
                  <div className="trend-nums">
                    <span>Masuk {money(m.income)}</span>
                    <span>Keluar {money(m.expense)}</span>
                    <b className={m.net < 0 ? "negative" : ""}>{m.net < 0 ? "Defisit" : "Surplus"} {money(Math.abs(m.net))}</b>
                  </div>
                </div>
              ))}
            </div>

            <div className="panel">
              <div className="panel-heading"><div><h3>Pengeluaran per kategori</h3><p>{monthLabel(p.month)} · total {money(p.breakdown.total)}</p></div></div>
              {p.breakdown.slices.length === 0 ? <Empty text="Belum ada pengeluaran di bulan ini." /> : p.breakdown.slices.map(sl => (
                <div className="cat-row" key={sl.categoryId} role="group" aria-label={`Pengeluaran ${sl.name}`}>
                  <div className="cat-head"><strong>{sl.name}</strong><span>{money(sl.amount)} · {Math.round(sl.percent)}%</span></div>
                  <div className="cat-bar" aria-hidden="true"><span style={{ width: `${sl.percent}%` }} /></div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

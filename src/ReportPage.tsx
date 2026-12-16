import { useState } from "react";
import { ChevronDown, Download, Pencil, Printer } from "lucide-react";
import { formatRupiah, type Account, type Category, type Transaction } from "./db";
import { monthLabel, monthLabelShort, shiftMonth } from "./budgetRules";
import { getPeriodStartDay, monthKeyLocal } from "./dateUtils";
import {
  buildCategoryTrend, changePercent, expensesOfCategory, incomesOfCategory, savingsRate, trimLeadingEmpty,
  type CategoryChange, type CategoryComparison, type CategorySlice, type MonthTotals, type Pace
} from "./reportRules";
import { Empty, MonthSwitch } from "./components";

const money = formatRupiah;
const dateShort = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short" });

interface Props {
  month: string;
  isCurrentMonth: boolean;
  totals: MonthTotals;
  trend: MonthTotals[];
  comparison: CategoryComparison;
  incomeSummary: { slices: CategorySlice[]; total: number };
  pace: Pace | null;
  /** Transaksi aktif (tanpa sampah) untuk rincian per kategori dan ekspor. */
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  hasAnyData: boolean;
  onShiftMonth: (delta: number) => void;
  onGoCurrent: () => void;
  onExportCsv: () => void;
  /** Buka form edit transaksi (sama dengan di halaman Transaksi), misalnya untuk membetulkan kategori. */
  onEditTransaction: (id: string) => void;
}

function deltaText(sl: CategoryChange): { text: string; tone: "up" | "down" | "same" | "new" } {
  if (sl.previous === 0) return { text: "Baru, belum ada di periode pembanding", tone: "new" };
  if (sl.delta === 0) return { text: "Sama dengan periode pembanding", tone: "same" };
  const up = sl.delta > 0;
  const pct = sl.deltaPercent === null ? "" : ` (${up ? "+" : "−"}${Math.abs(sl.deltaPercent)}%)`;
  return { text: `${up ? "Naik" : "Turun"} ${money(Math.abs(sl.delta))}${pct}`, tone: up ? "up" : "down" };
}

export function ReportPage(p: Props) {
  const { totals: t, comparison: cmp, pace, incomeSummary } = p;
  const [openCat, setOpenCat] = useState<string | null>(null);
  const [openIncCat, setOpenIncCat] = useState<string | null>(null);
  const [trendCategoryId, setTrendCategoryId] = useState<string>("");
  const rate = savingsRate(t.income, t.net);
  const prevMonth = shiftMonth(p.month, -1);
  // Periode berjalan dibandingkan dengan jumlah hari yang sama di periode lalu (cmp.sameDays), bukan dengan periode penuh.
  const expenseChange = changePercent(t.expense, cmp.previousTotal);
  const trend = trimLeadingEmpty(p.trend);
  const trendMax = Math.max(1, ...trend.flatMap(m => [m.income, m.expense]));
  const selectedCat = trendCategoryId ? p.categories.find(c => c.id === trendCategoryId) : undefined;
  const catTrend = selectedCat ? buildCategoryTrend(p.month, 6, selectedCat.id, selectedCat.type, p.transactions) : null;
  const catTrendMax = catTrend ? Math.max(1, ...catTrend.map(pt => pt.amount)) : 1;
  const unit = getPeriodStartDay() > 1 ? "periode" : "bulan";
  const hasPeriodTx = p.transactions.some(x => monthKeyLocal(x.date) === p.month);
  const showDeltas = cmp.previousTotal > 0;
  const accountName = (id: string) => p.accounts.find(a => a.id === id)?.name ?? "—";
  const bar = (v: number, max = trendMax) => `${Math.max(3, (v / max) * 100)}%`;

  return (
    <section className="content stack">
      <div className="section-heading">
        <div><h2>Laporan</h2><p>Arus kas dan pengeluaran per kategori.</p></div>
        <div className="heading-actions print-hide">
          <button className="secondary-button" onClick={p.onExportCsv} disabled={!hasPeriodTx} title={hasPeriodTx ? "Unduh transaksi periode ini sebagai CSV" : "Belum ada transaksi di periode ini"}>
            <Download size={15} /> Unduh CSV
          </button>
          <button type="button" className="secondary-button" onClick={() => window.print()} disabled={!p.hasAnyData} title="Cetak ringkasan atau simpan sebagai PDF">
            <Printer size={15} /> Cetak / PDF
          </button>
        </div>
      </div>

      <MonthSwitch month={p.month} isCurrentMonth={p.isCurrentMonth} onShift={p.onShiftMonth} onGoCurrent={p.onGoCurrent} />
      {p.isCurrentMonth && <p className="muted small-text month-note">{unit === "periode" ? "Periode" : "Bulan"} berjalan: angka belum final.</p>}

      {!p.hasAnyData ? (
        <div className="panel"><Empty text="Belum ada transaksi. Laporan akan terisi setelah kamu mencatat pemasukan dan pengeluaran." /></div>
      ) : (
        <>
          <div className="summary-grid">
            <div className="summary-card"><div className="card-top"><span>Pemasukan</span></div><strong>{money(t.income)}</strong><small className="positive">Uang masuk</small></div>
            <div className="summary-card">
              <div className="card-top"><span>Pengeluaran</span></div><strong>{money(t.expense)}</strong>
              <small className="negative">
                {expenseChange === null ? "Uang keluar" : expenseChange === 0 ? `Sama dengan ${monthLabel(prevMonth)}` : `${expenseChange > 0 ? "Naik" : "Turun"} ${Math.abs(expenseChange)}% dibanding ${monthLabel(prevMonth)}`}
                {expenseChange !== null && cmp.sameDays !== null ? ` (${cmp.sameDays} hari pertama)` : ""}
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

          {pace && (
            <div className="panel pace-panel" role="group" aria-label="Laju pengeluaran">
              <div className="panel-heading"><div><h3>Laju pengeluaran</h3><p>Hari ke-{pace.elapsedDays} dari {pace.totalDays} · sisa {pace.daysLeft} hari termasuk hari ini</p></div></div>
              <div className="pace-grid">
                <div><span>Rata-rata per hari</span><strong>{money(pace.avgPerDay)}</strong><small>Pengeluaran sejauh ini dibagi hari berjalan</small></div>
                <div><span>Proyeksi pengeluaran</span><strong>{money(pace.projectedExpense)}</strong><small>Sampai akhir periode, kalau polanya sama</small></div>
                {pace.projectedNet !== null && pace.netSoFar !== null && pace.safePerDay !== null ? (
                  <>
                    <div><span>{pace.projectedNet < 0 ? "Proyeksi defisit" : "Proyeksi sisa"}</span><strong className={pace.projectedNet < 0 ? "negative" : ""}>{money(Math.abs(pace.projectedNet))}</strong><small>Pemasukan dikurangi proyeksi pengeluaran</small></div>
                    <div>
                      <span>Batas aman per hari</span>
                      <strong className={pace.netSoFar <= 0 ? "negative" : ""}>{money(pace.safePerDay)}</strong>
                      <small>{pace.netSoFar <= 0 ? "Pengeluaran sudah melewati pemasukan periode ini" : `Sisa ${money(pace.netSoFar)} untuk ${pace.daysLeft} hari`}</small>
                    </div>
                  </>
                ) : (
                  <div className="pace-note">Belum ada pemasukan, jadi proyeksi dan batas harian belum dihitung.</div>
                )}
              </div>
              <p className="muted small-text">Proyeksi kasar (rata-rata harian × jumlah hari); tagihan atau belanja besar yang belum terjadi belum dihitung.</p>
            </div>
          )}

          <div className="two-column report-columns">
            <div className="panel">
              <div className="panel-heading">
                <div><h3>Tren {unit}</h3><p>{selectedCat ? `Kategori ${selectedCat.name} · 6 ${unit} terakhir` : `Pemasukan dan pengeluaran, sampai 6 ${unit} terakhir`}</p></div>
                {p.categories.length > 0 && (
                  <select className="trend-cat-select print-hide" aria-label="Pilih kategori untuk tren" value={trendCategoryId} onChange={e => setTrendCategoryId(e.target.value)}>
                    <option value="">Semua (Masuk & Keluar)</option>
                    {p.categories.map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.type === "income" ? "Masuk" : "Keluar"})</option>
                    ))}
                  </select>
                )}
              </div>
              {catTrend && selectedCat ? (
                <>
                  <div className="trend-legend" aria-hidden="true">
                    <span><i className={`dot ${selectedCat.type === "income" ? "in" : "out"}`} /> {selectedCat.name}</span>
                  </div>
                  {catTrend.map(pt => (
                    <div className={`trend-row ${pt.month === p.month ? "selected" : ""}`} key={pt.month} role="group" aria-label={`Tren kategori ${monthLabelShort(pt.month)}`}>
                      <div className="trend-label">{monthLabelShort(pt.month)}</div>
                      <div className="trend-bars" aria-hidden="true">
                        {pt.amount > 0 && <div className={`bar ${selectedCat.type === "income" ? "in" : "out"}`} style={{ width: bar(pt.amount, catTrendMax) }} />}
                      </div>
                      <div className="trend-nums">
                        <b>{money(pt.amount)}</b>
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                <>
                  <div className="trend-legend" aria-hidden="true"><span><i className="dot in" /> Masuk</span><span><i className="dot out" /> Keluar</span></div>
                  {trend.map(m => (
                    <div className={`trend-row ${m.month === p.month ? "selected" : ""}`} key={m.month} role="group" aria-label={`Tren ${monthLabelShort(m.month)}`}>
                      <div className="trend-label">{monthLabelShort(m.month)}</div>
                      <div className="trend-bars" aria-hidden="true">
                        {m.income > 0 && <div className="bar in" style={{ width: bar(m.income) }} />}
                        {m.expense > 0 && <div className="bar out" style={{ width: bar(m.expense) }} />}
                      </div>
                      <div className="trend-nums">
                        <span>Masuk {money(m.income)}</span>
                        <span>Keluar {money(m.expense)}</span>
                        <b className={m.net < 0 ? "negative" : ""}>{m.net < 0 ? "Defisit" : "Surplus"} {money(Math.abs(m.net))}</b>
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="panel">
              <div className="panel-heading"><div><h3>Pengeluaran per kategori</h3><p>{monthLabel(p.month)} · total {money(cmp.total)}</p></div></div>
              {showDeltas && cmp.slices.length > 0 && (
                <p className="muted small-text cat-basis">
                  Dibanding {monthLabel(prevMonth)}{cmp.sameDays !== null ? `, ${cmp.sameDays} hari pertama saja` : ""}. Ketuk kategori untuk lihat transaksinya.
                </p>
              )}
              {cmp.slices.length === 0 ? <Empty text={`Belum ada pengeluaran di ${unit} ini.`} /> : cmp.slices.map(sl => {
                const open = openCat === sl.categoryId;
                const d = deltaText(sl);
                const items = open ? expensesOfCategory(p.month, sl.categoryId, p.transactions) : [];
                const body = (
                  <>
                    <div className="cat-head"><strong>{sl.amount > 0 && <ChevronDown size={14} className={`cat-chevron ${open ? "open" : ""}`} />}{sl.name}</strong><span>{money(sl.amount)} · {Math.round(sl.percent)}%</span></div>
                    <div className="cat-bar" aria-hidden="true"><span style={{ width: `${sl.percent}%` }} /></div>
                    {showDeltas && <div className={`cat-delta ${d.tone}`}>{d.text}</div>}
                  </>
                );
                return (
                  <div className="cat-row" key={sl.categoryId} role="group" aria-label={`Pengeluaran ${sl.name}`}>
                    {sl.amount > 0
                      ? <button type="button" className="cat-toggle" aria-expanded={open} onClick={() => setOpenCat(open ? null : sl.categoryId)}>{body}</button>
                      : <div className="cat-toggle static">{body}</div>}
                    {open && (
                      <ul className="cat-tx" aria-label={`Transaksi ${sl.name}`}>
                        {items.map(x => (
                          <li key={x.id}>
                            <button type="button" className="cat-tx-row" aria-label={`Edit transaksi: ${x.description || "tanpa keterangan"}`} title="Ketuk untuk edit, misalnya kalau salah kategori" onClick={() => p.onEditTransaction(x.id)}>
                              <span className="cat-tx-date">{dateShort.format(x.date)}</span>
                              <span className="cat-tx-desc">{x.description || "(tanpa keterangan)"}<small>{accountName(x.accountId)}</small></span>
                              <b>{money(x.amount)}</b>
                              <Pencil size={13} className="cat-tx-edit" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {incomeSummary.slices.length > 0 && (
            <div className="panel">
              <div className="panel-heading"><div><h3>Pemasukan per kategori</h3><p>{monthLabel(p.month)} · total {money(incomeSummary.total)}</p></div></div>
              {incomeSummary.slices.map(sl => {
                const open = openIncCat === sl.categoryId;
                const items = open ? incomesOfCategory(p.month, sl.categoryId, p.transactions) : [];
                return (
                  <div className="cat-row" key={sl.categoryId} role="group" aria-label={`Pemasukan ${sl.name}`}>
                    <button type="button" className="cat-toggle" aria-expanded={open} onClick={() => setOpenIncCat(open ? null : sl.categoryId)}>
                      <div className="cat-head"><strong><ChevronDown size={14} className={`cat-chevron ${open ? "open" : ""}`} />{sl.name}</strong><span>{money(sl.amount)} · {Math.round(sl.percent)}%</span></div>
                      <div className="cat-bar income-bar" aria-hidden="true"><span style={{ width: `${sl.percent}%` }} /></div>
                    </button>
                    {open && (
                      <ul className="cat-tx" aria-label={`Transaksi ${sl.name}`}>
                        {items.map(x => (
                          <li key={x.id}>
                            <button type="button" className="cat-tx-row" aria-label={`Edit transaksi: ${x.description || "tanpa keterangan"}`} title="Ketuk untuk edit" onClick={() => p.onEditTransaction(x.id)}>
                              <span className="cat-tx-date">{dateShort.format(x.date)}</span>
                              <span className="cat-tx-desc">{x.description || "(tanpa keterangan)"}<small>{accountName(x.accountId)}</small></span>
                              <b>{money(x.amount)}</b>
                              <Pencil size={13} className="cat-tx-edit" aria-hidden="true" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}

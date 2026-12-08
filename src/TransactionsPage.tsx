import { useMemo, useState } from "react";
import { Plus, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { TransactionTable } from "./components";
import { dateInputValue, periodRange } from "./dateUtils";
import { formatRupiah, type Account, type Category, type Transaction } from "./db";
import {
  EMPTY_FILTER, TX_PAGE_SIZE, dateRangeError, filterTransactions, isFilterActive, summarizeTransactions, type TxFilter
} from "./transactionFilter";

interface Props {
  live: Transaction[]; // sudah urut tanggal terbaru dulu
  trash: Transaction[];
  accounts: Account[]; // semua rekening, termasuk yang diarsipkan
  categories: Category[];
  showTrash: boolean;
  /** Kunci periode berjalan (yyyy-MM) dan namanya ("Bulan ini" / "Periode ini"), untuk tombol isi tanggal cepat. */
  periodKey: string;
  periodLabel: string;
  onShowTrash: (show: boolean) => void;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
  onRestore: (id: string) => void;
  onPurge: (id: string) => void;
  onEmptyTrash: () => void;
}

export function TransactionsPage({
  live, trash, accounts, categories, showTrash, periodKey, periodLabel,
  onShowTrash, onAdd, onEdit, onDelete, onRestore, onPurge, onEmptyTrash
}: Props) {
  const [filter, setFilter] = useState<TxFilter>(EMPTY_FILTER);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [visible, setVisible] = useState(TX_PAGE_SIZE);

  const update = (patch: Partial<TxFilter>) => {
    setFilter(f => ({ ...f, ...patch }));
    setVisible(TX_PAGE_SIZE);
  };
  const reset = () => { setFilter(EMPTY_FILTER); setVisible(TX_PAGE_SIZE); };

  const active = isFilterActive(filter);
  const rangeError = dateRangeError(filter);
  const advancedCount = [filter.type !== "all", filter.accountId, filter.categoryId, filter.from, filter.to].filter(Boolean).length;

  const filtered = useMemo(() => filterTransactions(live, filter, accounts, categories), [live, filter, accounts, categories]);
  const summary = useMemo(() => summarizeTransactions(filtered), [filtered]);
  const shown = filtered.slice(0, visible);
  const remaining = filtered.length - shown.length;

  // Kategori yang ditawarkan mengikuti jenis yang dipilih (transfer tidak punya kategori).
  const categoryOptions = categories.filter(c => filter.type === "all" || c.type === filter.type);

  function changeType(type: TxFilter["type"]) {
    const keep = filter.categoryId && categories.find(c => c.id === filter.categoryId && (type === "all" || c.type === type));
    update({ type, categoryId: keep ? filter.categoryId : "" });
  }

  function fillCurrentPeriod() {
    const { start, end } = periodRange(periodKey);
    update({ from: dateInputValue(start), to: dateInputValue(end) });
  }

  return (
    <section className="content">
      <div className="section-heading">
        <div>
          <h2>{showTrash ? "Sampah transaksi" : "Semua transaksi"}</h2>
          <p>{showTrash ? "Tidak dihitung ke saldo. Pulihkan atau hapus permanen." : "Pemasukan, pengeluaran, dan transfer."}</p>
        </div>
        <div className="heading-actions">
          {showTrash ? (
            <>
              <button className="secondary-button" onClick={() => onShowTrash(false)}>Kembali</button>
              <button className="secondary-button" disabled={trash.length === 0} onClick={onEmptyTrash}><Trash2 size={15} /> Kosongkan sampah</button>
            </>
          ) : (
            <>
              <button className="secondary-button" onClick={() => onShowTrash(true)}><Trash2 size={15} /> Sampah ({trash.length})</button>
              <button className="primary-button" onClick={onAdd}><Plus size={17} /> Tambah</button>
            </>
          )}
        </div>
      </div>

      {showTrash ? (
        <TransactionTable mode="trash" txs={trash} accounts={accounts} categories={categories} emptyText="Sampah kosong." onRestore={onRestore} onPurge={onPurge} />
      ) : (
        <>
          <div className="panel tx-filter" role="search" aria-label="Cari dan filter transaksi">
            <div className="tx-filter-main">
              <label className="tx-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Cari transaksi"
                  placeholder="Cari keterangan, kategori, rekening, atau nominal"
                  value={filter.query}
                  maxLength={100}
                  onChange={e => update({ query: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="secondary-button"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced(v => !v)}
              >
                <SlidersHorizontal size={15} /> Filter{advancedCount > 0 ? ` (${advancedCount})` : ""}
              </button>
              {active && <button type="button" className="text-button" onClick={reset}><X size={14} /> Reset</button>}
            </div>

            {showAdvanced && (
              <div className="tx-filter-grid">
                <label className="field"><span>Jenis</span>
                  <select aria-label="Filter jenis" value={filter.type} onChange={e => changeType(e.target.value as TxFilter["type"])}>
                    <option value="all">Semua jenis</option>
                    <option value="income">Masuk</option>
                    <option value="expense">Keluar</option>
                    <option value="transfer">Transfer</option>
                  </select>
                </label>
                <label className="field"><span>Rekening</span>
                  <select aria-label="Filter rekening" value={filter.accountId} onChange={e => update({ accountId: e.target.value })}>
                    <option value="">Semua rekening</option>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}{a.isActive ? "" : " (arsip)"}</option>)}
                  </select>
                </label>
                <label className="field"><span>Kategori</span>
                  <select aria-label="Filter kategori" value={filter.categoryId} disabled={filter.type === "transfer"} onChange={e => update({ categoryId: e.target.value })}>
                    <option value="">Semua kategori</option>
                    {categoryOptions.map(c => <option key={c.id} value={c.id}>{c.name}{c.isActive ? "" : " (nonaktif)"}</option>)}
                  </select>
                </label>
                <label className="field"><span>Dari tanggal</span>
                  <input type="date" aria-label="Dari tanggal" value={filter.from} onChange={e => update({ from: e.target.value })} />
                </label>
                <label className="field"><span>Sampai tanggal</span>
                  <input type="date" aria-label="Sampai tanggal" value={filter.to} onChange={e => update({ to: e.target.value })} />
                </label>
                <div className="tx-filter-quick">
                  <button type="button" className="text-button" onClick={fillCurrentPeriod}>{periodLabel}</button>
                </div>
              </div>
            )}
            {rangeError && <div className="form-error" role="alert">{rangeError}</div>}
          </div>

          <p className="tx-result" aria-live="polite">
            {active
              ? <>Menampilkan {filtered.length} dari {live.length} transaksi{filtered.length > 0 && <> · Masuk {formatRupiah(summary.income)} · Keluar {formatRupiah(summary.expense)}</>}</>
              : <>{live.length} transaksi</>}
          </p>

          <TransactionTable
            mode="live"
            txs={shown}
            accounts={accounts}
            categories={categories}
            emptyText={active ? "Tidak ada transaksi yang cocok dengan filter." : "Belum ada transaksi."}
            onEdit={onEdit}
            onDelete={onDelete}
          />
          {remaining > 0 && (
            <div className="tx-more">
              <button type="button" className="secondary-button" onClick={() => setVisible(v => v + TX_PAGE_SIZE)}>
                Tampilkan {Math.min(TX_PAGE_SIZE, remaining)} lagi (sisa {remaining})
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

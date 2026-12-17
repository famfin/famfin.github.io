import { Archive, ArchiveRestore, Pencil, Plus, Wallet } from "lucide-react";
import { ACCOUNT_TYPE_LABEL } from "./accountRules";
import { displayMoney } from "./components";
import { type calculateBalances } from "./db";

type BalancedAccount = ReturnType<typeof calculateBalances>[number];

interface Props {
  activeBalances: BalancedAccount[];
  archivedBalances: BalancedAccount[];
  hideBalances?: boolean;
  onAdd: () => void;
  onEdit: (account: BalancedAccount) => void;
  onArchive: (account: BalancedAccount) => void;
  onUnarchive: (id: string) => void;
}

export function AccountsPage({ activeBalances, archivedBalances, hideBalances = false, onAdd, onEdit, onArchive, onUnarchive }: Props) {
  const showMoney = (n: number) => displayMoney(n, hideBalances);
  return (
    <section className="content stack">
      <div className="section-heading">
        <div><h2>Rekening & dompet</h2><p>Tempat kamu menyimpan uang.</p></div>
        <button className="primary-button" onClick={() => onAdd()}><Plus size={17} /> Tambah rekening</button>
      </div>
      <div className="account-grid">
        {activeBalances.map(a => (
          <div className="panel account-card" key={a.id}>
            <div className="account-avatar large"><Wallet /></div>
            <span className="muted">{ACCOUNT_TYPE_LABEL[a.type]}</span>
            <h3>{a.name}</h3>
            <strong>{showMoney(a.balance)}</strong>
            <small>Saldo saat ini</small>
            <div className="muted small-text">Saldo awal: {showMoney(a.initialBalance)}</div>
            <div className="card-actions">
              <button className="secondary-button small" onClick={() => onEdit(a)}><Pencil size={13} /> Edit</button>
              <button className="secondary-button small" onClick={() => onArchive(a)}><Archive size={13} /> Arsipkan</button>
            </div>
          </div>
        ))}
      </div>
      {archivedBalances.length > 0 && (
        <>
          <h3 className="section-sub">Rekening diarsipkan ({archivedBalances.length})</h3>
          <div className="account-grid">
            {archivedBalances.map(a => (
              <div className="panel account-card archived" key={a.id}>
                <span className="muted">{ACCOUNT_TYPE_LABEL[a.type]} · diarsipkan</span>
                <h3>{a.name}</h3>
                <small>Riwayat transaksinya tetap tersimpan.</small>
                <div className="card-actions">
                  <button className="secondary-button small" onClick={() => onUnarchive(a.id)}><ArchiveRestore size={13} /> Aktifkan kembali</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

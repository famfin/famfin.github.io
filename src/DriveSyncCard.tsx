import { useEffect, useState } from "react";
import { Cloud, RefreshCw, Trash2, Unlink, X } from "lucide-react";
import { validatePassphrase } from "./backupCrypto";
import { exportBackup } from "./backup";
import { isDriveConfigured, revokeSession, withToken } from "./driveAuth";
import { whoAmI, type RemoteFile } from "./driveApi";
import { getSessionPassphrase, setSessionPassphrase } from "./driveSession";
import { deleteRemote, describeSyncError, disconnectLocal, hasUnsyncedChanges, isConnected, lastSyncAt, pullRemote, pushLocal, setConnected, syncNow, type SyncOutcome } from "./driveSync";
import { describeLastBackup } from "./storage";

interface Props {
  flash: (text: string) => void;
  /** Dipanggil setelah data lokal diganti dari Drive, supaya tampilan memuat ulang. */
  onDataReplaced: () => Promise<void>;
  /** Dipanggil setelah sync berhasil (dihitung sebagai backup). */
  onBackupDone: (at: Date) => void;
}

type Choice = { reason: "first" | "both-changed"; remote: RemoteFile };

export function DriveSyncCard({ flash, onDataReplaced, onBackupDone }: Props) {
  const [connected, setConnectedState] = useState(() => isConnected());
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastSync, setLastSync] = useState<Date | null>(() => lastSyncAt());
  const [dirty, setDirty] = useState<boolean | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);

  useEffect(() => {
    let alive = true;
    if (connected) hasUnsyncedChanges().then(d => { if (alive) setDirty(d); }).catch(() => { /* status saja */ });
    return () => { alive = false; };
  }, [connected, lastSync]);

  if (!isDriveConfigured()) {
    return (
      <div className="panel backup-card" data-testid="drive-card">
        <div className="backup-icon"><Cloud /></div>
        <h3>Sinkron Google Drive</h3>
        <p className="backup-hint">Belum diaktifkan di build ini. Isi <code>VITE_GOOGLE_CLIENT_ID</code> saat build (lihat README) untuk memakai sinkron antar perangkat.</p>
      </div>
    );
  }

  function finish(outcome: SyncOutcome) {
    if (outcome.kind === "choose") { setChoice({ reason: outcome.reason, remote: outcome.remote }); return; }
    if (outcome.kind === "noop") { flash("Sudah sinkron. Tidak ada yang berubah."); return; }
    setLastSync(outcome.at);
    onBackupDone(outcome.at);
    flash(outcome.kind === "uploaded" ? "Sync berhasil: data perangkat ini sudah tersimpan di Drive." : "Sync berhasil: data dari Drive sudah dimuat ke perangkat ini.");
  }

  async function run(job: (passphrase: string) => Promise<SyncOutcome>, passphrase: string, replaced: boolean) {
    setBusy(true); setError("");
    try {
      const outcome = await job(passphrase);
      if (outcome.kind === "downloaded" || replaced) await onDataReplaced();
      setSessionPassphrase(passphrase); setPass(""); setPass2("");
      setConnected(true); setConnectedState(true);
      finish(outcome);
      void withToken(whoAmI).then(setEmail).catch(() => { /* opsional */ });
    } catch (e) {
      setError(describeSyncError(e));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    const passphrase = getSessionPassphrase() ?? pass;
    const bad = validatePassphrase(passphrase);
    if (bad) { setError(bad.replace("Password backup", "Password sinkron")); return; }
    if (!connected && getSessionPassphrase() === null && pass !== pass2) { setError("Ulangi password tidak sama."); return; }
    await run(p => withToken(token => syncNow({ token, passphrase: p })), passphrase, false);
  }

  async function chooseRemote() {
    const c = choice; if (!c) return;
    setChoice(null);
    await run(p => withToken(token => pullRemote({ token, passphrase: p }, c.remote)), getSessionPassphrase() ?? pass, true);
  }
  async function chooseLocal() {
    const c = choice; if (!c) return;
    setChoice(null);
    await run(p => withToken(token => pushLocal({ token, passphrase: p }, c.remote, false)), getSessionPassphrase() ?? pass, false);
  }
  async function downloadLocalFirst() {
    try {
      onBackupDone(await exportBackup(getSessionPassphrase() ?? (pass || undefined)));
      flash("Backup perangkat ini diunduh. Sekarang pilih sisi mana yang dipakai.");
    } catch (e) { setError(describeSyncError(e)); }
  }

  async function disconnect() {
    if (!confirm("Putuskan Google Drive di perangkat ini? Salinan di Drive tidak dihapus dan data di perangkat ini tetap ada.")) return;
    const revoked = await revokeSession().catch(() => false);
    disconnectLocal();
    setConnectedState(false); setLastSync(null); setDirty(null); setEmail(null); setError("");
    flash(revoked ? "Drive diputuskan dan izin dicabut." : "Drive diputuskan di perangkat ini. Untuk mencabut izin sepenuhnya, hapus FamFin dari pengaturan akun Google.");
  }

  async function removeRemote() {
    if (!confirm("Hapus salinan sinkron di Google Drive? Data di perangkat ini tidak berubah. Perangkat lain tidak bisa sync sampai ada yang mengunggah lagi.")) return;
    setBusy(true); setError("");
    try {
      const existed = await withToken(deleteRemote);
      setLastSync(null);
      flash(existed ? "Salinan di Drive dihapus." : "Tidak ada salinan di Drive.");
    } catch (e) { setError(describeSyncError(e)); } finally { setBusy(false); }
  }

  const needPass = getSessionPassphrase() === null;

  return (
    <div className="panel backup-card" data-testid="drive-card">
      <div className="backup-icon"><Cloud /></div>
      <h3>Sinkron Google Drive</h3>
      <p>Simpan snapshot terenkripsi di Drive-mu, lalu muat di perangkat lain. Disimpan di folder tersembunyi aplikasi; FamFin tidak bisa melihat file Drive lainnya.</p>

      {connected && (
        <div className="status-text" style={{ marginBottom: 12 }}>
          <strong>{email ? `Terhubung: ${email}` : "Terhubung"}</strong>
          <small>Sync terakhir: {describeLastBackup(lastSync)}</small>
          {dirty === true && <small>Ada perubahan di perangkat ini yang belum di-sync.</small>}
          {dirty === false && <small>Tidak ada perubahan sejak sync terakhir.</small>}
        </div>
      )}

      {needPass && (
        <label className="field"><span>Password sinkron</span><input type="password" autoComplete="new-password" maxLength={200} placeholder="Minimal 8 karakter" value={pass} onChange={e => setPass(e.target.value)} /></label>
      )}
      {needPass && !connected && (
        <label className="field"><span>Ulangi password</span><input type="password" autoComplete="new-password" maxLength={200} value={pass2} onChange={e => setPass2(e.target.value)} /></label>
      )}
      {error && <div className="form-error" role="alert">{error}</div>}
      <p className="backup-hint">Data dienkripsi di perangkat (AES-256) sebelum diunggah. Pakai password yang sama di semua perangkat. Lupa password = data di Drive tidak bisa dibuka, tidak ada reset. Ini snapshot, bukan penggabungan: kalau dua perangkat sama-sama berubah, kamu diminta memilih satu sisi.</p>

      <div className="drive-actions">
        <button className="primary-button" onClick={submit} disabled={busy}><RefreshCw size={17} /> {busy ? "Memproses…" : connected ? "Sync sekarang" : "Hubungkan & sync"}</button>
        {connected && <button className="secondary-button" onClick={disconnect} disabled={busy}><Unlink size={16} /> Putuskan</button>}
        {connected && <button className="secondary-button" onClick={removeRemote} disabled={busy}><Trash2 size={16} /> Hapus salinan Drive</button>}
      </div>

      {choice && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setChoice(null); }}>
          <div className="modal" role="dialog" aria-label="Pilih data yang dipakai">
            <div className="modal-header">
              <div>
                <h2>Pilih data yang dipakai</h2>
                <p>{choice.reason === "first"
                  ? "Perangkat ini sudah berisi data, dan di Drive juga sudah ada data FamFin."
                  : "Data di perangkat ini dan di Drive sama-sama berubah sejak sync terakhir."} Tidak ada penggabungan otomatis; sisi yang tidak dipilih akan tertimpa.</p>
              </div>
              <button type="button" className="icon-button" aria-label="Tutup" onClick={() => setChoice(null)}><X /></button>
            </div>
            <div className="modal-actions" style={{ flexDirection: "column", alignItems: "stretch" }}>
              <button className="secondary-button" onClick={downloadLocalFirst}>Unduh backup perangkat ini dulu</button>
              <button className="primary-button" onClick={chooseRemote}>Pakai data Drive (ganti data perangkat ini)</button>
              <button className="primary-button" onClick={chooseLocal}>Timpa Drive dengan data perangkat ini</button>
              <button className="secondary-button" onClick={() => setChoice(null)}>Batal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


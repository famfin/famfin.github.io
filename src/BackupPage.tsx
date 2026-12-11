import { Download, RefreshCw, Share2, ShieldAlert, ShieldCheck, Upload } from "lucide-react";
import { PeriodSettings } from "./PeriodSettings";
import { PinSettings } from "./PinSettings";
import { APP_NAME, OFFLINE_NOTE, TAGLINE } from "./brand";
import { describeLastBackup, type backupStatus, type getLastBackupAt, type PersistStatus } from "./storage";
import type { SnapshotInfo } from "./backup";
import { isNativeAndroid } from "./nativeBridge";

interface Props {
  // Export
  backupPass: string;
  setBackupPass: (v: string) => void;
  backupPass2: string;
  setBackupPass2: (v: string) => void;
  exportError: string;
  onExport: () => void;
  /** Tombol Bagikan hanya ditampilkan kalau browser mendukung Web Share untuk file. */
  canShare: boolean;
  onShare: () => void;
  // Restore
  onRestore: (file?: File) => void;
  snapshot: SnapshotInfo | null;
  onUndoRestore: () => void | Promise<void>;
  // Perlindungan data
  bStatus: ReturnType<typeof backupStatus>;
  lastBackup: ReturnType<typeof getLastBackupAt>;
  persist: PersistStatus;
  onEnablePersistence: () => void;
  // Pengaturan lain
  periodStartDay: number;
  monthKey: string;
  onChangePeriodStartDay: (day: number) => void;
  flash: Parameters<typeof PinSettings>[0]["flash"];
}

export function BackupPage({
  backupPass, setBackupPass, backupPass2, setBackupPass2, exportError, onExport, canShare, onShare,
  onRestore, snapshot, onUndoRestore,
  bStatus, lastBackup, persist, onEnablePersistence,
  periodStartDay, monthKey, onChangePeriodStartDay, flash
}: Props) {
  const nativeAndroid = isNativeAndroid();
  return (
    <section className="content">
      <div className="section-heading"><div><h2>Backup & restore</h2><p>Amankan salinan datamu.</p></div></div>
      <div className="backup-grid">
        <div className="panel backup-card">
          <div className="backup-icon"><Download /></div>
          <h3>Export backup</h3>
          <p>Unduh semua datamu dalam satu file JSON.</p>
          <label className="field"><span>Password backup (opsional)</span><input type="password" autoComplete="new-password" maxLength={200} placeholder="Kosongkan untuk backup biasa" value={backupPass} onChange={e => setBackupPass(e.target.value)} /></label>
          {backupPass !== "" && <label className="field"><span>Ulangi password</span><input type="password" autoComplete="new-password" maxLength={200} value={backupPass2} onChange={e => setBackupPass2(e.target.value)} /></label>}
          {exportError && <div className="form-error" role="alert">{exportError}</div>}
          <p className="backup-hint">Dengan password, file dienkripsi (AES-256). Lupa password = file tak bisa dipulihkan. Pakai password beda dari PIN, min. 8 karakter.</p>
          <div className="backup-actions">
            <button className="primary-button" onClick={onExport}><Download size={17} /> Download backup</button>
            {canShare && <button className="secondary-button" onClick={onShare}><Share2 size={17} /> Bagikan / simpan ke cloud</button>}
          </div>
          {canShare && <p className="backup-hint">Bagikan membuka menu share HP: pilih Drive, WhatsApp, atau email untuk menyimpan file di luar browser. Pastikan file benar-benar tersimpan di tujuan.</p>}
        </div>
        <div className="panel backup-card">
          <div className="backup-icon blue"><Upload /></div>
          <h3>Restore backup</h3>
          <p>Pulihkan dari file backup. Data saat ini akan diganti, termasuk tanggal mulai periode kalau backup membawanya.</p>
          <label className="secondary-button"><Upload size={17} /> Pilih file backup<input type="file" accept="application/json,.json" hidden onChange={e => { onRestore(e.target.files?.[0]); e.target.value = ""; }} /></label>
          {snapshot && (
            <div className="snapshot-box">
              <p className="backup-hint">
                Salinan otomatis sebelum restore terakhir: {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(snapshot.createdAt)} · {snapshot.transactionCount} transaksi.
                Hanya satu salinan, tersimpan di browser ini, dan hilang kalau data situs dihapus.
              </p>
              <button
                className="secondary-button"
                onClick={() => { if (confirm("Data sekarang akan diganti dengan salinan sebelum restore. Data sekarang disimpan sebagai salinan baru. Lanjutkan?")) void onUndoRestore(); }}
              >
                Pulihkan data sebelum restore
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="panel protection">
        <div className="panel-heading"><div><h3>Perlindungan data</h3><p>Status backup & penyimpanan</p></div></div>
        <div className="status-row">
          <div className={`status-icon ${bStatus.level === "ok" ? "ok" : "warn"}`}>{bStatus.level === "ok" ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}</div>
          <div className="status-text">
            <strong>Backup terakhir</strong>
            <small>{describeLastBackup(lastBackup)}</small>
            <small>Dicatat saat file diunduh. Pastikan file benar-benar tersimpan di tempat yang aman.</small>
          </div>
        </div>
        <div className="status-row">
          <div className={`status-icon ${persist === "granted" ? "ok" : "warn"}`}>{persist === "granted" ? <ShieldCheck size={18} /> : <ShieldAlert size={18} />}</div>
          <div className="status-text">
            <strong>Penyimpanan permanen</strong>
            <small>
              {nativeAndroid && "Aktif di penyimpanan internal aplikasi Android. Data terpisah dari browser dan tidak terhapus saat membersihkan cache Chrome."}
              {!nativeAndroid && persist === "granted" && "Aktif. Browser tidak akan menghapus data situs ini secara otomatis saat penyimpanan menipis."}
              {!nativeAndroid && persist === "not-granted" && "Belum aktif. Browser boleh menghapus data situs ini kalau penyimpanan perangkat menipis."}
              {!nativeAndroid && persist === "unsupported" && "Tidak didukung browser ini. Andalkan backup berkala."}
            </small>
            <small>{nativeAndroid ? "Menghapus data aplikasi atau mencopot (uninstall) aplikasi tetap menghapus semua data, jadi backup berkala tetap wajib." : "Ini bukan jaminan: menghapus data situs secara manual tetap menghapus semuanya."}</small>
          </div>
          {persist === "not-granted" && <button className="secondary-button small" onClick={onEnablePersistence}>Aktifkan</button>}
        </div>
      </div>

      <PeriodSettings startDay={periodStartDay} currentKey={monthKey} onChange={onChangePeriodStartDay} />

      <PinSettings flash={flash} />

      <div className="panel about">
        <h3>Tentang {APP_NAME}</h3>
        <p>{TAGLINE}</p>
        <p className="muted small-text">{OFFLINE_NOTE}</p>
        <p className="muted small-text">
          Versi {__APP_VERSION__} · <a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noopener noreferrer">Kebijakan privasi</a> · <a href={`${import.meta.env.BASE_URL}THIRD_PARTY_NOTICES.txt`} target="_blank" rel="noopener noreferrer">Lisensi pihak ketiga</a>
        </p>
      </div>

      <div className="privacy-note">
        <RefreshCw size={18} />
        <div>
          <strong>Data tersimpan secara lokal</strong>
          <p>{nativeAndroid ? "Data disimpan di ruang internal aplikasi pada perangkat ini. Backup berkala ke tempat aman." : "Data disimpan di browser perangkat ini. Backup berkala ke tempat aman."}</p>
        </div>
      </div>
    </section>
  );
}

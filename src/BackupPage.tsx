import { Bell, Download, Eye, EyeOff, FolderDown, GitMerge, Moon, RefreshCw, Share2, ShieldAlert, ShieldCheck, Sun, Upload } from "lucide-react";
import { PeriodSettings } from "./PeriodSettings";
import { PinSettings } from "./PinSettings";
import { DonateCard } from "./DonateCard";
import { APP_NAME, OFFLINE_NOTE, TAGLINE } from "./brand";
import { describeLastBackup, type backupStatus, type getLastBackupAt, type PersistStatus } from "./storage";
import type { SnapshotInfo } from "./backup";
import type { ThemeMode } from "./preferences";
import type { NotificationPermissionState } from "./reminders";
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
  // Restore & Merge
  onRestore: (file?: File) => void;
  onMerge: (file?: File) => void;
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
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  hideBalances: boolean;
  onToggleHideBalances: (on: boolean) => void;
  reminderEnabled: boolean;
  notificationPermission: NotificationPermissionState;
  onToggleReminder: (on: boolean) => void | Promise<void>;
  autoBackupEnabled: boolean;
  onToggleAutoBackup: (on: boolean) => void | Promise<void>;
  onSaveLocalAutoBackup: () => void | Promise<void>;
  flash: Parameters<typeof PinSettings>[0]["flash"];
}

export function BackupPage({
  backupPass, setBackupPass, backupPass2, setBackupPass2, exportError, onExport, canShare, onShare,
  onRestore, onMerge, snapshot, onUndoRestore,
  bStatus, lastBackup, persist, onEnablePersistence,
  periodStartDay, monthKey, onChangePeriodStartDay,
  themeMode, onChangeThemeMode, hideBalances, onToggleHideBalances,
  reminderEnabled, notificationPermission, onToggleReminder,
  autoBackupEnabled, onToggleAutoBackup, onSaveLocalAutoBackup,
  flash
}: Props) {
  const canPicker = typeof window !== "undefined" && typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function";
  const nativeAndroid = isNativeAndroid();
  return (
    <section className="content stack">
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
          <h3>Restore & gabung backup</h3>
          <p>Pulihkan seluruh data dari file backup, atau gabungkan data baru dari anggota keluarga.</p>
          <div className="backup-actions">
            <label className="secondary-button"><Upload size={17} /> Pilih file backup<input type="file" accept="application/json,text/plain,.json,.txt" hidden onChange={e => { onRestore(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <label className="secondary-button"><GitMerge size={17} /> Gabung backup (Merge)<input type="file" data-restore-mode="merge" accept="application/json,text/plain,.json,.txt" hidden onChange={e => { onMerge(e.target.files?.[0]); e.target.value = ""; }} /></label>
          </div>
          <p className="backup-hint"><strong>Pilih file backup</strong> mengganti seluruh data (termasuk tanggal mulai periode jika ada). <strong>Gabung backup</strong> hanya menambah data baru dan memperbarui transaksi yang lebih baru.</p>
          {snapshot && (
            <div className="snapshot-box">
              <p className="backup-hint">
                Salinan otomatis sebelum restore terakhir: {new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(snapshot.createdAt)} · {snapshot.transactionCount} transaksi.
                Hanya satu salinan, tersimpan di browser ini, dan hilang kalau data situs dihapus.
              </p>
              <button
                className="secondary-button"
                onClick={() => void onUndoRestore()}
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
              {persist === "granted" && "Aktif. Browser tidak akan menghapus data situs ini secara otomatis saat penyimpanan menipis."}
              {persist === "not-granted" && "Belum aktif. Browser boleh menghapus data situs ini kalau penyimpanan perangkat menipis."}
              {persist === "unsupported" && "Tidak didukung browser ini. Andalkan backup berkala."}
            </small>
            <small>Ini bukan jaminan: menghapus data situs secara manual tetap menghapus semuanya.</small>
          </div>
          {persist === "not-granted" && <button className="secondary-button small" onClick={onEnablePersistence}>Aktifkan</button>}
        </div>
        {(nativeAndroid || canPicker) && (
          <div className="status-row">
            <div className={`status-icon ${autoBackupEnabled ? "ok" : "warn"}`}><FolderDown size={18} /></div>
            <div className="status-text">
              <strong>Auto-backup lokal</strong>
              <small>
                {nativeAndroid
                  ? "Simpan salinan otomatis ke folder Documents/FamFin di perangkat Android saat aplikasi ditutup ke latar belakang."
                  : "Simpan salinan langsung ke file pilihanmu lewat pemilih berkas perangkat."}
              </small>
            </div>
            {nativeAndroid ? (
              <button type="button" className="secondary-button small" onClick={() => void onToggleAutoBackup(!autoBackupEnabled)}>
                {autoBackupEnabled ? "Matikan" : "Aktifkan"}
              </button>
            ) : (
              <button type="button" className="secondary-button small" onClick={() => void onSaveLocalAutoBackup()}>
                Simpan ke file
              </button>
            )}
          </div>
        )}
      </div>

      <div className="panel protection">
        <div className="panel-heading"><div><h3>Tampilan & pengingat</h3><p>Tema, privasi layar, dan notifikasi lokal</p></div></div>
        <div className="status-row">
          <div className="status-icon ok">{themeMode === "dark" ? <Moon size={18} /> : <Sun size={18} />}</div>
          <div className="status-text">
            <strong>Tema tampilan</strong>
            <small>Pilih mode terang, gelap, atau ikuti pengaturan perangkat.</small>
          </div>
          <div className="type-switch theme-switch" role="group" aria-label="Pilih tema tampilan">
            {(["system", "light", "dark"] as const).map(m => (
              <button key={m} type="button" aria-pressed={themeMode === m} className={themeMode === m ? "selected" : ""} onClick={() => onChangeThemeMode(m)}>
                {m === "system" ? "Sistem" : m === "light" ? "Terang" : "Gelap"}
              </button>
            ))}
          </div>
        </div>
        <div className="status-row">
          <div className="status-icon ok">{hideBalances ? <EyeOff size={18} /> : <Eye size={18} />}</div>
          <div className="status-text">
            <strong>Sembunyikan saldo</strong>
            <small>Samarkan angka saldo dan nominal di Dashboard serta Rekening saat membuka app di tempat umum.</small>
          </div>
          <button type="button" className="secondary-button small" aria-pressed={hideBalances} onClick={() => onToggleHideBalances(!hideBalances)}>
            {hideBalances ? "Tampilkan saldo" : "Sembunyikan"}
          </button>
        </div>
        <div className="status-row">
          <div className={`status-icon ${reminderEnabled && notificationPermission === "granted" ? "ok" : "warn"}`}><Bell size={18} /></div>
          <div className="status-text">
            <strong>Pengingat lokal</strong>
            <small>
              {notificationPermission === "unsupported"
                ? "Browser ini tidak mendukung Web Notification; pengingat tetap tampil di Dashboard."
                : notificationPermission === "denied"
                  ? "Izin notifikasi diblokir di pengaturan browser/sistem. Pengingat tetap tampil di dalam aplikasi."
                  : isNativeAndroid()
                    ? "Notifikasi dijadwalkan otomatis jam 09.00: H-1 dan hari-H untuk tagihan dan hutang/piutang, tanpa perlu membuka aplikasi. Jadwal diperbarui tiap data berubah."
                    : "Tampilkan notifikasi saat aplikasi dibuka jika ada tagihan/hutang jatuh tempo hari ini atau backup sudah lama."}
            </small>
          </div>
          {notificationPermission !== "unsupported" && (
            <button type="button" className="secondary-button small" onClick={() => void onToggleReminder(!reminderEnabled)}>
              {reminderEnabled ? "Matikan" : "Aktifkan"}
            </button>
          )}
        </div>
      </div>

      <PeriodSettings startDay={periodStartDay} currentKey={monthKey} onChange={onChangePeriodStartDay} />

      <PinSettings flash={flash} />

      <DonateCard />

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
          <p>Data disimpan di browser perangkat ini. Backup berkala ke tempat aman.</p>
        </div>
      </div>
    </section>
  );
}

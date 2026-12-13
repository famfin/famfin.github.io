import { differenceInCalendarDays } from "date-fns";
import { isNativeAndroid } from "./nativeBridge";

// Kunci localStorage memakai nama lama agar pengguna yang sudah ada tidak kehilangan catatan "backup terakhir".
const LAST_BACKUP_KEY = "family_finance_last_backup_at";
const PERSIST_ASKED_KEY = "family_finance_persist_asked";

const BACKUP_ENCRYPT_KEY = "family_finance_backup_encrypt";

export const BACKUP_STALE_DAYS = 7;

/** Ingat apakah backup terakhir dienkripsi, supaya tombol "Backup sekarang" tidak diam-diam membuat file polos. */
export const getBackupEncryptPref = (): boolean => read(BACKUP_ENCRYPT_KEY) === "1";
export const setBackupEncryptPref = (on: boolean) => write(BACKUP_ENCRYPT_KEY, on ? "1" : "0");

// localStorage bisa melempar error (mode privat, kuota, diblokir) — jangan sampai app ikut crash.
function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* abaikan */ }
}

// ---------- Pengingat backup ----------

export function getLastBackupAt(): Date | null {
  const raw = read(LAST_BACKUP_KEY);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function markBackupDone(at: Date = new Date()): Date {
  write(LAST_BACKUP_KEY, at.toISOString());
  return at;
}

export interface BackupStatus {
  /** ok = tidak perlu pengingat; never = belum pernah backup; stale = sudah lewat batas hari */
  level: "ok" | "never" | "stale";
  days: number | null;
}

export function backupStatus(lastBackupAt: Date | null, hasData: boolean, now: Date = new Date()): BackupStatus {
  if (!hasData) return { level: "ok", days: null };
  if (!lastBackupAt) return { level: "never", days: null };
  const days = Math.max(0, differenceInCalendarDays(now, lastBackupAt));
  return { level: days >= BACKUP_STALE_DAYS ? "stale" : "ok", days };
}

export function backupBannerText(s: BackupStatus): string {
  if (s.level === "never") return "Data kamu belum pernah di-backup. Kalau browser menghapus data situs ini, semua catatan hilang.";
  return `Backup terakhir ${s.days} hari lalu. Disarankan backup minimal seminggu sekali.`;
}

export function describeLastBackup(lastBackupAt: Date | null, now: Date = new Date()): string {
  if (!lastBackupAt) return "Belum pernah di-backup";
  const days = Math.max(0, differenceInCalendarDays(now, lastBackupAt));
  const rel = days === 0 ? "Hari ini" : days === 1 ? "Kemarin" : `${days} hari lalu`;
  return `${rel} · ${new Intl.DateTimeFormat("id-ID", { dateStyle: "long" }).format(lastBackupAt)}`;
}

// ---------- Penyimpanan permanen ----------

export type PersistStatus = "granted" | "not-granted" | "unsupported";

/** Cek status tanpa memunculkan permintaan izin. */
export async function checkPersisted(): Promise<PersistStatus> {
  if (isNativeAndroid()) return "granted"; // data app Android bersifat privat dan tidak dibersihkan browser
  try {
    if (!navigator.storage?.persisted) return "unsupported";
    return (await navigator.storage.persisted()) ? "granted" : "not-granted";
  } catch {
    return "unsupported";
  }
}

/** Minta browser menandai penyimpanan situs ini sebagai permanen. Hasilnya bergantung keputusan browser. */
export async function requestPersistence(): Promise<PersistStatus> {
  if (isNativeAndroid()) return "granted";
  try {
    if (!navigator.storage?.persist) return "unsupported";
    if (await navigator.storage.persisted()) return "granted";
    return (await navigator.storage.persist()) ? "granted" : "not-granted";
  } catch {
    return "unsupported";
  }
}

export const hasAskedPersistence = () => read(PERSIST_ASKED_KEY) === "1";
export const markPersistenceAsked = () => write(PERSIST_ASKED_KEY, "1");

// Sinkron antar perangkat lewat Google Drive (appDataFolder): satu snapshot terenkripsi, bukan penggabungan per-catatan.
// Aturan keselamatan: data selalu dienkripsi di perangkat SEBELUM diunggah; file Drive dan data lokal hanya diganti setelah
// semuanya valid; kalau dua sisi sama-sama berubah, pengguna yang memilih (tidak ada tebak-tebakan).
import { db } from "./db";
import { dataFingerprint, readAllData, restoreFromJson, serializeBackup } from "./backup";
import { WrongPassphraseError, decryptBackup, encryptBackup, isEncryptedBackup, validatePassphrase } from "./backupCrypto";
import { DriveAuthError, DriveError, createFile, deleteFile, downloadFile, findSyncFile, updateFile, type RemoteFile } from "./driveApi";
import { clearDriveSession } from "./driveSession";
import { planSync, type SyncState } from "./syncRules";
import { markBackupDone } from "./storage";

const STATE_KEY = "famfin_drive_sync_state";
const CONNECTED_KEY = "famfin_drive_connected";

function read(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* abaikan */ } }
function drop(key: string) { try { localStorage.removeItem(key); } catch { /* abaikan */ } }

export const isConnected = (): boolean => read(CONNECTED_KEY) === "1";
export const setConnected = (on: boolean) => (on ? write(CONNECTED_KEY, "1") : drop(CONNECTED_KEY));

export function readSyncState(): SyncState | null {
  try {
    const o = JSON.parse(read(STATE_KEY) ?? "null") as Partial<SyncState> | null;
    if (o && typeof o.remoteMarker === "string" && typeof o.localHash === "string" && typeof o.at === "string") return o as SyncState;
  } catch { /* rusak = dianggap belum pernah sync */ }
  return null;
}
const writeSyncState = (s: SyncState) => write(STATE_KEY, JSON.stringify(s));
export const lastSyncAt = (): Date | null => { const s = readSyncState(); const d = s ? new Date(s.at) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };

/** Lepas perangkat ini dari Drive (file di Drive TIDAK dihapus). */
export function disconnectLocal() {
  setConnected(false);
  drop(STATE_KEY);
  clearDriveSession();
}

/** Apakah data lokal berbeda dari yang terakhir disinkronkan? null = belum pernah sync. */
export async function hasUnsyncedChanges(): Promise<boolean | null> {
  const s = readSyncState();
  if (!s) return null;
  return (await dataFingerprint(await readAllData())) !== s.localHash;
}

/** Perangkat yang baru dipasang: belum ada transaksi/anggaran/tagihan/target/hutang dan semua saldo awal 0. */
export async function localIsPristine(): Promise<boolean> {
  const counts = await Promise.all([db.transactions.count(), db.budgetItems.count(), db.recurringRules.count(), db.savingsGoals.count(), db.debts.count(), db.debtPayments.count()]);
  if (counts.some(n => n > 0)) return false;
  return (await db.accounts.toArray()).every(a => a.initialBalance === 0);
}

/** Drive berubah di antara pengecekan dan penulisan (perangkat lain sync bersamaan). Tidak ada yang ditimpa; ulangi sync. */
export class SyncConflictError extends Error {
  constructor() { super("Data di Drive baru saja berubah dari perangkat lain. Tidak ada yang ditimpa. Tekan Sync lagi."); this.name = "SyncConflictError"; }
}

export interface SyncContext { token: string; passphrase: string; /** hanya untuk tes */ iterations?: number }

export type SyncOutcome =
  | { kind: "noop"; at: Date | null }
  | { kind: "uploaded"; at: Date }
  | { kind: "downloaded"; at: Date }
  | { kind: "choose"; reason: "first" | "both-changed"; remote: RemoteFile };

export async function syncNow(ctx: SyncContext): Promise<SyncOutcome> {
  const bad = validatePassphrase(ctx.passphrase);
  if (bad) throw new Error(bad);
  const remote = await findSyncFile(ctx.token);
  const localHash = await dataFingerprint(await readAllData());
  const plan = planSync({ remote: remote?.marker ?? null, state: readSyncState(), localHash, localEmpty: await localIsPristine() });
  switch (plan.action) {
    case "noop": return { kind: "noop", at: lastSyncAt() };
    case "upload": return pushLocal(ctx, remote);
    case "download": return pullRemote(ctx, remote!);
    case "choose": return { kind: "choose", reason: plan.reason, remote: remote! };
  }
}

/** Unggah data lokal ke Drive. `guard` (bawaan) membatalkan kalau Drive berubah sejak `remote` dibaca; matikan hanya untuk "timpa" pilihan pengguna. */
export async function pushLocal(ctx: SyncContext, remote: RemoteFile | null, guard = true): Promise<SyncOutcome> {
  const data = await readAllData();
  const hash = await dataFingerprint(data);
  // Enkripsi dulu (lambat), baru cek penjaga tepat sebelum menulis, supaya jendela balapan sekecil mungkin.
  const body = await encryptBackup(serializeBackup(data), ctx.passphrase, ctx.iterations);
  if (guard) {
    const current = await findSyncFile(ctx.token);
    if ((current?.marker ?? null) !== (remote?.marker ?? null)) throw new SyncConflictError();
  }
  const written = remote ? await updateFile(ctx.token, remote.id, body) : await createFile(ctx.token, body);
  const at = markBackupDone();
  writeSyncState({ remoteMarker: written.marker, localHash: hash, at: at.toISOString() });
  return { kind: "uploaded", at };
}

/** Ganti data lokal dengan isi Drive. Data lokal tidak disentuh kalau password salah atau file rusak. */
export async function pullRemote(ctx: SyncContext, remote: RemoteFile): Promise<SyncOutcome> {
  const text = await downloadFile(ctx.token, remote.id);
  if (!isEncryptedBackup(text)) throw new DriveError("File di Drive bukan backup terenkripsi FamFin.");
  const plain = await decryptBackup(text, ctx.passphrase);
  await restoreFromJson(plain);
  const hash = await dataFingerprint(await readAllData());
  const at = markBackupDone();
  writeSyncState({ remoteMarker: remote.marker, localHash: hash, at: at.toISOString() });
  return { kind: "downloaded", at };
}

/** Hapus salinan di Drive. Mengembalikan false kalau memang tidak ada. Sync berikutnya akan membuat file baru dari data perangkat. */
export async function deleteRemote(token: string): Promise<boolean> {
  const remote = await findSyncFile(token);
  drop(STATE_KEY);
  if (!remote) return false;
  await deleteFile(token, remote.id);
  return true;
}

export function describeSyncError(err: unknown): string {
  if (err instanceof WrongPassphraseError) return "Password sinkron salah, atau file di Drive dibuat dengan password lain (mis. password diganti dari perangkat lain).";
  if (err instanceof DriveAuthError || err instanceof DriveError || err instanceof SyncConflictError) return err.message;
  return err instanceof Error ? err.message : "Sinkron gagal.";
}

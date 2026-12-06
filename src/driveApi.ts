// Klien Google Drive REST v3 minimal, hanya untuk folder tersembunyi aplikasi (appDataFolder).
// Scope drive.appdata: aplikasi TIDAK bisa melihat file Drive lain milik pengguna.
// Semua fungsi menerima access token dan memakai fetch global (bisa diganti di tes lewat vi.stubGlobal).

const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3";
export const SYNC_FILE_NAME = "famfin-sync.json";
const FIELDS = "id,modifiedTime,md5Checksum,size";

export interface RemoteFile {
  id: string;
  /** Penanda versi: md5 isi file; cadangan: modifiedTime. Berubah setiap kali file ditulis ulang (enkripsi memakai salt/iv acak). */
  marker: string;
  modifiedTime: string;
}

/** Token ditolak/kedaluwarsa (HTTP 401). Pemanggil boleh meminta token baru lalu mengulang sekali. */
export class DriveAuthError extends Error {
  constructor(message = "Sesi Google habis atau izin dicabut. Hubungkan lagi.") { super(message); this.name = "DriveAuthError"; }
}
export class DriveError extends Error {
  status: number;
  constructor(message: string, status = 0) { super(message); this.name = "DriveError"; this.status = status; }
}

interface RawFile { id: string; modifiedTime?: string; md5Checksum?: string }
const toRemote = (f: RawFile): RemoteFile => ({ id: f.id, marker: f.md5Checksum ?? f.modifiedTime ?? f.id, modifiedTime: f.modifiedTime ?? "" });

async function call(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token}` } });
  } catch {
    throw new DriveError("Tidak bisa menghubungi Google Drive. Cek koneksi internet.");
  }
  if (res.ok) return res;
  if (res.status === 401) throw new DriveAuthError();
  let detail = "";
  try { detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? ""; } catch { /* abaikan */ }
  if (res.status === 403) throw new DriveError(`Google menolak akses (403). Pastikan Google Drive API sudah diaktifkan di project Google Cloud dan izin Drive disetujui.${detail ? ` Detail: ${detail}` : ""}`, 403);
  if (res.status === 404) throw new DriveError("File tidak ditemukan di Google Drive.", 404);
  if (res.status === 429) throw new DriveError("Terlalu banyak permintaan ke Google. Coba lagi beberapa menit lagi.", 429);
  throw new DriveError(`Google Drive error ${res.status}.${detail ? ` ${detail}` : ""}`, res.status);
}

/** File sinkron terbaru di appDataFolder, atau null kalau belum ada. Kalau ada duplikat (dua perangkat membuat bersamaan), pakai yang terbaru. */
export async function findSyncFile(token: string): Promise<RemoteFile | null> {
  const q = new URLSearchParams({
    spaces: "appDataFolder",
    q: `name='${SYNC_FILE_NAME}' and trashed=false`,
    orderBy: "modifiedTime desc",
    pageSize: "5",
    fields: `files(${FIELDS})`
  });
  const res = await call(token, `${API}/files?${q}`);
  const { files } = (await res.json()) as { files?: RawFile[] };
  return files && files.length > 0 ? toRemote(files[0]) : null;
}

export async function downloadFile(token: string, id: string): Promise<string> {
  const res = await call(token, `${API}/files/${encodeURIComponent(id)}?alt=media`);
  return res.text();
}

export async function createFile(token: string, body: string): Promise<RemoteFile> {
  const boundary = `famfin${Math.random().toString(36).slice(2)}${Date.now()}`;
  const metadata = JSON.stringify({ name: SYNC_FILE_NAME, parents: ["appDataFolder"], mimeType: "application/json" });
  const multipart =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
  const res = await call(token, `${UPLOAD}/files?uploadType=multipart&fields=${encodeURIComponent(FIELDS)}`, {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: multipart
  });
  return toRemote((await res.json()) as RawFile);
}

export async function updateFile(token: string, id: string, body: string): Promise<RemoteFile> {
  const res = await call(token, `${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=${encodeURIComponent(FIELDS)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body
  });
  return toRemote((await res.json()) as RawFile);
}

export async function deleteFile(token: string, id: string): Promise<void> {
  await call(token, `${API}/files/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** Email akun Google yang terhubung. Opsional: gagal = null (jangan mengganggu sinkron). */
export async function whoAmI(token: string): Promise<string | null> {
  try {
    const res = await call(token, `${API}/about?fields=user(emailAddress)`);
    return ((await res.json()) as { user?: { emailAddress?: string } }).user?.emailAddress ?? null;
  } catch {
    return null;
  }
}

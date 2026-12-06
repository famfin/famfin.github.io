// Login Google lewat Google Identity Services (token model): popup, tanpa backend, tanpa client secret.
// Skrip Google BARU dimuat saat pengguna memakai fitur Drive (bukan saat aplikasi dibuka), jadi pengguna yang
// tidak memakai sinkron tidak pernah menghubungi Google. Token hanya di memori (lihat driveSession.ts).
import { DriveAuthError, DriveError } from "./driveApi";
import { getToken, peekToken, setToken, dropToken } from "./driveSession";

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const GIS_SRC = "https://accounts.google.com/gsi/client";

interface TokenResponse { access_token?: string; expires_in?: number | string; error?: string }
interface TokenClient { requestAccessToken(overrideConfig?: { prompt?: string }): void }
interface GoogleOauth2 {
  initTokenClient(config: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type?: string }) => void }): TokenClient;
  hasGrantedAllScopes(r: TokenResponse, ...scopes: string[]): boolean;
  revoke(token: string, done?: () => void): void;
}
declare global { interface Window { google?: { accounts?: { oauth2?: GoogleOauth2 } } } }

/** Client ID OAuth (publik, bukan rahasia) diisi saat build lewat VITE_GOOGLE_CLIENT_ID. */
export const getClientId = (): string => (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "").trim();
export const isDriveConfigured = (): boolean => getClientId() !== "";

let loading: Promise<GoogleOauth2> | null = null;

export function loadGis(): Promise<GoogleOauth2> {
  const ready = window.google?.accounts?.oauth2;
  if (ready) return Promise.resolve(ready);
  if (loading) return loading;
  loading = new Promise<GoogleOauth2>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = GIS_SRC;
    s.async = true;
    s.onload = () => {
      const o = window.google?.accounts?.oauth2;
      if (o) resolve(o); else { loading = null; reject(new DriveError("Library login Google gagal dimuat.")); }
    };
    s.onerror = () => { loading = null; s.remove(); reject(new DriveError("Tidak bisa memuat login Google. Cek koneksi internet.")); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Harus dipanggil dari tap/klik pengguna (popup login). Kalau browser memblokir popup, tekan tombolnya sekali lagi. */
export async function requestToken(): Promise<string> {
  const oauth = await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: getClientId(),
      scope: DRIVE_SCOPE,
      callback: r => {
        if (r.error || !r.access_token) {
          reject(new DriveAuthError(r.error === "access_denied" ? "Izin Google Drive ditolak." : `Login Google gagal${r.error ? ` (${r.error})` : ""}.`));
          return;
        }
        if (!oauth.hasGrantedAllScopes(r, DRIVE_SCOPE)) { reject(new DriveAuthError("Izin akses Drive belum diberikan. Setujui izin yang diminta Google.")); return; }
        setToken(r.access_token, Number(r.expires_in) || 3600);
        resolve(r.access_token);
      },
      error_callback: e => reject(new DriveAuthError(
        e.type === "popup_failed_to_open" ? "Popup login diblokir browser. Izinkan popup lalu tekan tombolnya lagi."
          : e.type === "popup_closed" ? "Login Google dibatalkan." : "Login Google gagal."))
    });
    client.requestAccessToken({ prompt: "" });
  });
}

export async function ensureToken(): Promise<string> {
  return getToken() ?? requestToken();
}

/** Jalankan operasi Drive; kalau token ditolak (401), minta token baru dan ulangi SEKALI. */
export async function withToken<T>(op: (token: string) => Promise<T>): Promise<T> {
  try {
    return await op(await ensureToken());
  } catch (e) {
    if (!(e instanceof DriveAuthError)) throw e;
    dropToken();
    return op(await requestToken());
  }
}

/** Cabut izin di sisi Google. Hanya bisa kalau token sesi masih ada; kalau tidak, pengguna bisa mencabutnya dari pengaturan akun Google. */
export async function revokeSession(): Promise<boolean> {
  const token = peekToken();
  dropToken();
  const oauth = window.google?.accounts?.oauth2;
  if (!token || !oauth) return false;
  await new Promise<void>(resolve => oauth.revoke(token, () => resolve()));
  return true;
}

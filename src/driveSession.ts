// Rahasia sesi sinkron Drive. SENGAJA hanya di memori (variabel modul): tidak pernah ditulis ke localStorage/IndexedDB.
// Hilang saat halaman dimuat ulang, saat aplikasi terkunci PIN, atau saat Drive diputuskan.
let accessToken: string | null = null;
let tokenExpiresAt = 0;
let passphrase: string | null = null;

export function setToken(token: string, expiresInSec: number, now: number = Date.now()) {
  accessToken = token;
  // Sisakan 60 detik supaya token yang hampir kedaluwarsa tidak dipakai di tengah operasi.
  tokenExpiresAt = now + Math.max(0, expiresInSec - 60) * 1000;
}
export function getToken(now: number = Date.now()): string | null {
  return accessToken !== null && now < tokenExpiresAt ? accessToken : null;
}
export function peekToken(): string | null { return accessToken; }
export function dropToken() { accessToken = null; tokenExpiresAt = 0; }

export const setSessionPassphrase = (p: string) => { passphrase = p; };
export const getSessionPassphrase = (): string | null => passphrase;

/** Hapus token DAN password dari memori. Dipanggil saat kunci PIN aktif dan saat Drive diputuskan. */
export function clearDriveSession() {
  dropToken();
  passphrase = null;
}

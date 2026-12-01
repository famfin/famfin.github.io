import { aesKeyFromPassword, fromBase64, randomBytes, toBase64 } from "./cryptoUtil";

// Backup terenkripsi: PBKDF2-SHA256 (password -> kunci) + AES-256-GCM. Semua lewat Web Crypto bawaan browser.
// Password TIDAK disimpan di mana pun. Lupa password = file tidak bisa dibuka, tidak ada jalur pemulihan.
export const BACKUP_KDF_ITERATIONS = 600_000;
const MIN_ITERATIONS = 1_000;
const MAX_ITERATIONS = 2_000_000; // batas atas supaya file buatan orang lain tidak bisa membuat app macet
export const MIN_PASSPHRASE = 8;
export const MAX_PASSPHRASE = 200;
const FORMAT = 1;
// AAD mengikat ciphertext ke format ini; mengubah header/format membuat dekripsi gagal.
const AAD = new TextEncoder().encode("FamFin-backup-v1");

export class PassphraseRequiredError extends Error {
  constructor() { super("Backup ini terenkripsi. Masukkan password backup."); this.name = "PassphraseRequiredError"; }
}
export class WrongPassphraseError extends Error {
  constructor() { super("Password salah, atau file backup rusak."); this.name = "WrongPassphraseError"; }
}

export function validatePassphrase(p: string): string | null {
  if (p.length < MIN_PASSPHRASE) return `Password backup minimal ${MIN_PASSPHRASE} karakter.`;
  if (p.length > MAX_PASSPHRASE) return `Password backup maksimal ${MAX_PASSPHRASE} karakter.`;
  return null;
}

interface Envelope { app: string; encrypted: true; format: number; kdf: "PBKDF2-SHA256"; iterations: number; salt: string; iv: string; data: string }

export async function encryptBackup(plainJson: string, passphrase: string, iterations: number = BACKUP_KDF_ITERATIONS): Promise<string> {
  const err = validatePassphrase(passphrase);
  if (err) throw new Error(err);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await aesKeyFromPassword(passphrase, salt, iterations);
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, new TextEncoder().encode(plainJson));
  const envelope: Envelope = { app: "FamFin", encrypted: true, format: FORMAT, kdf: "PBKDF2-SHA256", iterations, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(cipher)) };
  return JSON.stringify(envelope, null, 2);
}

function parseEnvelope(text: string): Envelope | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (typeof raw !== "object" || raw === null || (raw as { encrypted?: unknown }).encrypted !== true) return null;
  return raw as Envelope;
}

/** Benar kalau teks adalah amplop backup terenkripsi (bukan backup biasa). */
export const isEncryptedBackup = (text: string): boolean => parseEnvelope(text) !== null;

export async function decryptBackup(text: string, passphrase: string): Promise<string> {
  const env = parseEnvelope(text);
  if (!env) throw new Error("File bukan backup terenkripsi.");
  const bad = () => new Error("File backup terenkripsi rusak atau formatnya tidak didukung.");
  if (env.format !== FORMAT || env.kdf !== "PBKDF2-SHA256" || !Number.isInteger(env.iterations) || env.iterations < MIN_ITERATIONS || env.iterations > MAX_ITERATIONS) throw bad();
  let salt: Uint8Array, iv: Uint8Array, data: Uint8Array;
  try {
    if (typeof env.salt !== "string" || typeof env.iv !== "string" || typeof env.data !== "string") throw bad();
    salt = fromBase64(env.salt); iv = fromBase64(env.iv); data = fromBase64(env.data);
  } catch { throw bad(); }
  if (salt.length !== 16 || iv.length !== 12 || data.length < 16) throw bad();
  try {
    const key = await aesKeyFromPassword(passphrase, salt, env.iterations);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, data);
    return new TextDecoder().decode(plain);
  } catch {
    throw new WrongPassphraseError();
  }
}

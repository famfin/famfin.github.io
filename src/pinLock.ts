import { constantTimeEqual, fromBase64, pbkdf2Bits, randomBytes, toBase64 } from "./cryptoUtil";

// Kunci aplikasi (PIN). Ini pengaman TAMPILAN untuk orang yang meminjam HP, BUKAN enkripsi data:
// database tetap tersimpan polos di IndexedDB. PIN disimpan sebagai hash PBKDF2 + salt, bukan teks asli.
const PIN_KEY = "family_finance_pin";
const FAIL_KEY = "family_finance_pin_fail";
const BIO_CRED_KEY = "famfin_biometric_cred_id";

export const PIN_LENGTH = 6;
export const PIN_ITERATIONS = 210_000;
/** Setelah sekian kali salah berturut-turut, mulai ada jeda yang makin lama. */
export const FREE_ATTEMPTS = 5;
export const BASE_LOCK_SECONDS = 30;
export const MAX_LOCK_SECONDS = 900;
/** Aplikasi terkunci lagi kalau ditinggal (tab tersembunyi) selama ini atau lebih. */
export const RELOCK_AFTER_MS = 15_000;

function read(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } }
function write(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* abaikan */ } }
function drop(key: string) { try { localStorage.removeItem(key); } catch { /* abaikan */ } }

interface StoredPin { v: 1; iterations: number; salt: string; hash: string }
interface FailState { fails: number; lockedUntil: number }

function readPin(): StoredPin | null {
  const raw = read(PIN_KEY);
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<StoredPin>;
    if (o && o.v === 1 && typeof o.salt === "string" && typeof o.hash === "string" && Number.isInteger(o.iterations) && o.iterations! > 0) return o as StoredPin;
  } catch { /* rusak = dianggap tidak ada */ }
  return null;
}

export const hasPin = (): boolean => readPin() !== null;

export function validatePinFormat(pin: string): string | null {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin) ? null : `PIN harus tepat ${PIN_LENGTH} angka.`;
}

export async function setPin(pin: string, iterations: number = PIN_ITERATIONS): Promise<void> {
  const err = validatePinFormat(pin);
  if (err) throw new Error(err);
  const salt = randomBytes(16);
  const hash = await pbkdf2Bits(pin, salt, iterations);
  write(PIN_KEY, JSON.stringify({ v: 1, iterations, salt: toBase64(salt), hash: toBase64(hash) } satisfies StoredPin));
  drop(FAIL_KEY);
}

/** Matikan PIN (dan biometrik terkait). Pemanggil WAJIB sudah memverifikasi PIN lama lewat verifyPin. */
export function removePin(): void {
  drop(PIN_KEY);
  drop(FAIL_KEY);
  drop(BIO_CRED_KEY);
}

function readFails(): FailState {
  try {
    const o = JSON.parse(read(FAIL_KEY) ?? "null") as Partial<FailState> | null;
    if (o && Number.isInteger(o.fails) && typeof o.lockedUntil === "number") return { fails: o.fails!, lockedUntil: o.lockedUntil };
  } catch { /* abaikan */ }
  return { fails: 0, lockedUntil: 0 };
}

/** Sisa detik jeda (0 = boleh mencoba). */
export function lockWaitSeconds(now: number = Date.now()): number {
  const { lockedUntil } = readFails();
  return lockedUntil > now ? Math.ceil((lockedUntil - now) / 1000) : 0;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "wrong"; /** percobaan gratis tersisa sebelum jeda, 0 = sedang/baru kena jeda */ attemptsLeft: number; waitSec: number }
  | { ok: false; reason: "locked"; waitSec: number }
  | { ok: false; reason: "nopin" };

export async function verifyPin(pin: string, now: number = Date.now()): Promise<VerifyResult> {
  const stored = readPin();
  if (!stored) return { ok: false, reason: "nopin" };
  const wait = lockWaitSeconds(now);
  if (wait > 0) return { ok: false, reason: "locked", waitSec: wait };

  let match = false;
  if (validatePinFormat(pin) === null) {
    try {
      match = constantTimeEqual(await pbkdf2Bits(pin, fromBase64(stored.salt), stored.iterations), fromBase64(stored.hash));
    } catch { match = false; }
  }
  if (match) { drop(FAIL_KEY); return { ok: true }; }

  const fails = readFails().fails + 1;
  const waitSec = fails >= FREE_ATTEMPTS ? Math.min(MAX_LOCK_SECONDS, BASE_LOCK_SECONDS * 2 ** (fails - FREE_ATTEMPTS)) : 0;
  write(FAIL_KEY, JSON.stringify({ fails, lockedUntil: waitSec > 0 ? now + waitSec * 1000 : 0 } satisfies FailState));
  return { ok: false, reason: "wrong", attemptsLeft: Math.max(0, FREE_ATTEMPTS - fails), waitSec };
}

// ---------- Buka kunci biometrik perangkat (WebAuthn platform authenticator) ----------

export const hasBiometricUnlock = (): boolean => Boolean(read(BIO_CRED_KEY));
export const removeBiometricUnlock = (): void => drop(BIO_CRED_KEY);

export async function isBiometricSupported(): Promise<boolean> {
  if (typeof window === "undefined" || typeof PublicKeyCredential === "undefined") return false;
  if (typeof navigator === "undefined" || !navigator.credentials?.create || !navigator.credentials?.get) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") return false;
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerBiometricUnlock(): Promise<boolean> {
  if (!(await isBiometricSupported())) return false;
  const challenge = new Uint8Array(randomBytes(32)).buffer as ArrayBuffer;
  const userId = new Uint8Array(randomBytes(16)).buffer as ArrayBuffer;
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "FamFin" },
      user: { id: userId, name: "famfin-local", displayName: "Pengguna FamFin" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
      timeout: 60_000
    }
  });
  if (!cred || !("rawId" in cred)) return false;
  const rawId = new Uint8Array((cred as PublicKeyCredential).rawId);
  write(BIO_CRED_KEY, toBase64(rawId));
  return true;
}

export async function verifyBiometricUnlock(): Promise<boolean> {
  const idB64 = read(BIO_CRED_KEY);
  if (!idB64 || !(await isBiometricSupported())) return false;
  const challenge = new Uint8Array(randomBytes(32)).buffer as ArrayBuffer;
  const credId = new Uint8Array(fromBase64(idB64)).buffer as ArrayBuffer;
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      allowCredentials: [{ type: "public-key", id: credId, transports: ["internal"] }],
      userVerification: "required",
      timeout: 60_000
    }
  });
  if (!assertion) return false;
  drop(FAIL_KEY);
  return true;
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Fingerprint, Lock } from "lucide-react";
import { APP_NAME } from "./brand";
import { PIN_LENGTH, RELOCK_AFTER_MS, hasBiometricUnlock, hasPin, isBiometricSupported, lockWaitSeconds, verifyBiometricUnlock, verifyPin } from "./pinLock";

/** Menutup seluruh aplikasi dengan layar PIN. Saat terkunci, isi aplikasi TIDAK dirender sama sekali. */
export function PinGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(() => hasPin());
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    function onVisibility() {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current === null ? 0 : Date.now() - hiddenAt.current;
      hiddenAt.current = null;
      if (hasPin() && away >= RELOCK_AFTER_MS) setLocked(true);
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  if (locked && hasPin()) return <LockScreen onUnlock={() => setLocked(false)} />;
  return <>{children}</>;
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [wait, setWait] = useState(() => lockWaitSeconds());
  const [busy, setBusy] = useState(false);
  const [canBiometric, setCanBiometric] = useState(false);

  useEffect(() => {
    if (!hasBiometricUnlock()) return;
    void isBiometricSupported().then(ok => setCanBiometric(ok));
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setInterval(() => setWait(lockWaitSeconds()), 1000);
    return () => clearInterval(t);
  }, [wait]);

  async function tryBiometric() {
    if (busy || wait > 0) return;
    setBusy(true);
    setError("");
    try {
      const ok = await verifyBiometricUnlock();
      if (ok) { onUnlock(); return; }
      setError("Verifikasi biometrik gagal. Gunakan PIN.");
    } catch {
      setError("Verifikasi biometrik dibatalkan. Gunakan PIN.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(value: string) {
    if (busy || wait > 0) return;
    setBusy(true);
    const r = await verifyPin(value);
    setBusy(false);
    if (r.ok) { onUnlock(); return; }
    setPin("");
    if (r.reason === "locked") { setWait(r.waitSec); setError(""); return; }
    if (r.reason === "wrong") {
      if (r.waitSec > 0) { setWait(r.waitSec); setError("PIN salah."); }
      else setError(`PIN salah. ${r.attemptsLeft} percobaan lagi sebelum dikunci sementara.`);
    }
  }

  return (
    <main className="lock-screen">
      <form className="lock-card" aria-label="Buka kunci" onSubmit={e => { e.preventDefault(); void submit(pin); }}>
        <div className="lock-icon"><Lock size={26} /></div>
        <h1>{APP_NAME} terkunci</h1>
        <p>Masukkan PIN {PIN_LENGTH} angka untuk membuka.</p>
        <label className="field">
          <span>PIN</span>
          <input
            autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH}
            disabled={wait > 0 || busy} value={pin}
            onChange={e => {
              const v = e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH);
              setPin(v);
              if (v.length === PIN_LENGTH) void submit(v);
            }}
          />
        </label>
        {wait > 0 && <div className="form-error" role="alert">Terlalu banyak percobaan salah. Coba lagi dalam {wait} detik.</div>}
        {wait <= 0 && error && <div className="form-error" role="alert">{error}</div>}
        <button className="primary-button" type="submit" disabled={wait > 0 || busy || pin.length !== PIN_LENGTH}>Buka</button>
        {canBiometric && (
          <button type="button" className="secondary-button" disabled={wait > 0 || busy} onClick={() => void tryBiometric()}>
            <Fingerprint size={17} /> Buka dengan biometrik
          </button>
        )}
        <small className="muted">Lupa PIN? Tidak ada reset. Hapus data situs di pengaturan browser, lalu restore dari file backup.</small>
      </form>
    </main>
  );
}

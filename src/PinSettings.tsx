import { useEffect, useState } from "react";
import { Fingerprint, Lock, X } from "lucide-react";
import {
  PIN_LENGTH, hasBiometricUnlock, hasPin, isBiometricSupported, registerBiometricUnlock,
  removeBiometricUnlock, removePin, setPin, validatePinFormat, verifyPin, type VerifyResult
} from "./pinLock";

type Mode = "enable" | "change" | "disable";
const TITLE: Record<Mode, string> = { enable: "Aktifkan PIN", change: "Ubah PIN", disable: "Matikan PIN" };

function verifyMessage(r: Exclude<VerifyResult, { ok: true }>): string {
  if (r.reason === "locked") return `Terlalu banyak percobaan salah. Coba lagi dalam ${r.waitSec} detik.`;
  if (r.reason === "wrong") return r.waitSec > 0 ? `PIN lama salah. Dikunci sementara ${r.waitSec} detik.` : "PIN lama salah.";
  return "PIN belum aktif.";
}

const digits = (v: string) => v.replace(/\D/g, "").slice(0, PIN_LENGTH);

export function PinSettings({ flash }: { flash: (text: string) => void }) {
  const [enabled, setEnabled] = useState(() => hasPin());
  const [bioSupported, setBioSupported] = useState(false);
  const [bioEnabled, setBioEnabled] = useState(() => hasBiometricUnlock());
  const [mode, setMode] = useState<Mode | null>(null);
  const [oldPin, setOldPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void isBiometricSupported().then(setBioSupported);
  }, []);

  function open(m: Mode) { setMode(m); setOldPin(""); setNewPin(""); setAgain(""); setError(""); }
  const close = () => setMode(null);

  async function toggleBiometric() {
    if (bioEnabled) {
      removeBiometricUnlock();
      setBioEnabled(false);
      flash("Buka kunci biometrik dimatikan.");
      return;
    }
    try {
      const ok = await registerBiometricUnlock();
      setBioEnabled(ok);
      flash(ok ? "Sidik jari / biometrik perangkat diaktifkan sebagai pelengkap PIN." : "Perangkat tidak mendukung biometrik.");
    } catch {
      flash("Pendaftaran biometrik dibatalkan.");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!mode || busy) return;
    setBusy(true);
    try {
      if (mode !== "enable") {
        const r = await verifyPin(oldPin);
        if (!r.ok) { setError(verifyMessage(r)); return; }
      }
      if (mode === "disable") {
        removePin(); setEnabled(false); setBioEnabled(false); close(); flash("PIN dimatikan."); return;
      }
      const bad = validatePinFormat(newPin);
      if (bad) { setError(bad); return; }
      if (newPin !== again) { setError("Ulangi PIN tidak sama."); return; }
      await setPin(newPin);
      setEnabled(true); close();
      flash(mode === "enable" ? "PIN aktif. Aplikasi terkunci saat dibuka ulang." : "PIN diubah.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel protection">
      <div className="panel-heading"><div><h3>Kunci aplikasi (PIN)</h3><p>Pengaman kalau HP dipinjam orang</p></div></div>
      <div className="status-row">
        <div className={`status-icon ${enabled ? "ok" : "warn"}`}><Lock size={18} /></div>
        <div className="status-text">
          <strong>{enabled ? "PIN aktif" : "PIN belum aktif"}</strong>
          <small>Aplikasi minta PIN {PIN_LENGTH} angka saat dibuka, dan terkunci lagi kalau ditinggal 15 detik atau lebih.</small>
          <small>Ini penghalang tampilan, bukan enkripsi data: orang yang menguasai browser ini dengan teknis masih bisa membaca datanya. Lupa PIN tidak bisa direset; satu-satunya jalan hapus data situs lalu restore dari backup.</small>
        </div>
        {enabled ? (
          <span className="bill-actions">
            <button className="secondary-button small" onClick={() => open("change")}>Ubah PIN</button>
            <button className="secondary-button small" onClick={() => open("disable")}>Matikan PIN</button>
          </span>
        ) : (
          <button className="primary-button small" onClick={() => open("enable")}>Aktifkan PIN</button>
        )}
      </div>
      {(() => {
        const bioReady = enabled && bioSupported;
        const hint = !enabled
          ? "Aktifkan PIN dulu; biometrik hanya jadi pelengkap PIN."
          : !bioSupported
            ? "Perangkat atau browser ini belum menyediakan biometrik untuk web (butuh sidik jari/wajah/PIN layar yang sudah diatur, dan koneksi aman https)."
            : "Gunakan sidik jari / pengenalan wajah perangkat sebagai pelengkap PIN 6 angka.";
        return (
          <div className="status-row">
            <div className={`status-icon ${bioReady && bioEnabled ? "ok" : "warn"}`}><Fingerprint size={18} /></div>
            <div className="status-text">
              <strong>Buka dengan biometrik perangkat</strong>
              <small>{hint}</small>
            </div>
            <button type="button" className="secondary-button small" disabled={!bioReady} onClick={() => void toggleBiometric()}>
              {bioEnabled ? "Matikan biometrik" : "Aktifkan biometrik"}
            </button>
          </div>
        );
      })()}

      {mode && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
          <form className="modal" onSubmit={submit} aria-label={TITLE[mode]}>
            <div className="modal-header">
              <div><h2>{TITLE[mode]}</h2><p>{mode === "enable" ? `Pilih PIN ${PIN_LENGTH} angka dan ingat baik-baik.` : mode === "change" ? "Masukkan PIN lama, lalu PIN baru." : "Masukkan PIN lama untuk mematikan."}</p></div>
              <button type="button" className="icon-button" aria-label="Tutup" onClick={close}><X /></button>
            </div>
            {error && <div className="form-error" role="alert">{error}</div>}
            {mode !== "enable" && (
              <label className="field"><span>PIN lama</span><input autoFocus type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH} value={oldPin} onChange={e => setOldPin(digits(e.target.value))} /></label>
            )}
            {mode !== "disable" && (
              <>
                <label className="field"><span>PIN baru</span><input autoFocus={mode === "enable"} type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH} value={newPin} onChange={e => setNewPin(digits(e.target.value))} /></label>
                <label className="field"><span>Ulangi PIN baru</span><input type="password" inputMode="numeric" autoComplete="off" maxLength={PIN_LENGTH} value={again} onChange={e => setAgain(digits(e.target.value))} /></label>
              </>
            )}
            <div className="modal-actions">
              <button type="button" className="secondary-button" onClick={close}>Batal</button>
              <button className="primary-button" type="submit" disabled={busy}>{mode === "disable" ? "Matikan PIN" : "Simpan PIN"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

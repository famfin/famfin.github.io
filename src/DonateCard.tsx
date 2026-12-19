import { useEffect, useState } from "react";
import { Coffee, Download, X } from "lucide-react";
import { APP_NAME, DONATE_QRIS_FILE } from "./brand";
import { isNativeAndroid } from "./nativeBridge";

/**
 * Kartu "Dukung FamFin" + dialog QRIS. Tidak tampil kalau gambar QRIS belum ada saat build (lihat __DONATE_QRIS__ di vite.config.ts).
 * Juga disembunyikan di aplikasi Android (Play Store): kebijakan Payments Google Play melarang mengarahkan pengguna ke metode
 * bayar selain Play Billing di dalam aplikasi, dengan pengecualian donasi ke organisasi bebas pajak. Versi web/PWA tidak terpengaruh.
 */
export function DonateCard({ enabled = __DONATE_QRIS__ }: { enabled?: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!enabled || isNativeAndroid()) return null;
  const src = `${import.meta.env.BASE_URL}${DONATE_QRIS_FILE}`;
  return (
    <div className="panel donate">
      <h3>Dukung {APP_NAME}</h3>
      <p>{APP_NAME} gratis dan tanpa iklan. Kalau terbantu, kamu boleh traktir kopi lewat QRIS. Sukarela, dan tidak membuka fitur apa pun.</p>
      <button type="button" className="secondary-button" onClick={() => setOpen(true)}><Coffee size={15} /> Traktir kopi (QRIS)</button>
      {open && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal donate-modal" role="dialog" aria-modal="true" aria-label="Donasi lewat QRIS">
            <div className="modal-header">
              <div><h2>Traktir kopi</h2><p>Scan dengan e-wallet atau m-banking apa pun yang mendukung QRIS.</p></div>
              <button type="button" className="icon-button" aria-label="Tutup" autoFocus onClick={() => setOpen(false)}><X /></button>
            </div>
            <img className="donate-qr" src={src} alt="Kode QRIS untuk donasi FamFin" />
            <p className="muted small-text">Isi nominal bebas, lalu pastikan nama penerima sesuai sebelum membayar. Pembayaran terjadi di aplikasi e-wallet/bank kamu, bukan di {APP_NAME}; {APP_NAME} tidak mencatat siapa yang berdonasi.</p>
            <p className="muted small-text">Sedang membuka {APP_NAME} di HP yang sama? Simpan gambarnya dulu, lalu pilih dari galeri di aplikasi pembayaranmu.</p>
            <div className="modal-actions">
              <a className="secondary-button" href={src} download="qris-famfin.png"><Download size={15} /> Simpan gambar</a>
              <button type="button" className="primary-button" onClick={() => setOpen(false)}>Tutup</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

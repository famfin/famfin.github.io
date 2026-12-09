import type { FormEvent, ReactNode } from "react";
import { X } from "lucide-react";

interface Props {
  /** Nama form untuk pembaca layar (aria-label) */
  label: string;
  title: ReactNode;
  subtitle?: ReactNode;
  /** Pesan error di bawah header (tampil sebagai role="alert") */
  error?: string;
  submitLabel: ReactNode;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
  children: ReactNode;
}

/** Kerangka modal form: klik latar = tutup, header + tombol Tutup, error, badan form, lalu Batal / kirim. */
export function ModalForm({ label, title, subtitle, error, submitLabel, onSubmit, onClose, children }: Props) {
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" onSubmit={onSubmit} aria-label={label}>
        <div className="modal-header">
          <div><h2>{title}</h2>{subtitle !== undefined && <p>{subtitle}</p>}</div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}><X /></button>
        </div>
        {error && <div className="form-error" role="alert">{error}</div>}
        {children}
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Batal</button>
          <button className="primary-button" type="submit">{submitLabel}</button>
        </div>
      </form>
    </div>
  );
}

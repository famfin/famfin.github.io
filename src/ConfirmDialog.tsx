import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";

export interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
}

interface Props {
  state: ConfirmState | null;
  onClose: () => void;
}

export function ConfirmDialog({ state, onClose }: Props) {
  useEffect(() => {
    if (!state) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, onClose]);

  if (!state) return null;

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-label={state.title}>
        <div className="modal-header">
          <div className="confirm-head">
            <span className={`confirm-badge ${state.danger ? "danger" : ""}`} aria-hidden="true">
              <AlertTriangle size={18} />
            </span>
            <div>
              <h2>{state.title}</h2>
            </div>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={onClose}><X /></button>
        </div>
        <p className="confirm-message">{state.message}</p>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onClose}>Batal</button>
          <button
            type="button"
            autoFocus
            className={state.danger ? "primary-button danger-button" : "primary-button"}
            onClick={() => {
              const fn = state.onConfirm;
              onClose();
              void fn();
            }}
          >
            {state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

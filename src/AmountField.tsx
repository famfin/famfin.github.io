import { formatRupiah } from "./db";

const QUICK_STEPS = [
  { label: "+10rb", delta: 10_000 },
  { label: "+50rb", delta: 50_000 },
  { label: "+100rb", delta: 100_000 },
  { label: "+500rb", delta: 500_000 }
] as const;

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  min?: number;
  required?: boolean;
  autoFocus?: boolean;
  showQuick?: boolean;
}

/**
 * Input nominal rupiah: tetap memakai <input type="number" step="1"> agar validasi native & keyboard angka bekerja konsisten,
 * sambil menampilkan pratinjau format ribuan (Rp 1.500.000) dan tombol tambah cepat di HP.
 */
export function AmountField({ label, value, onChange, placeholder = "Contoh: 50000", min = 1, required = false, autoFocus = false, showQuick = true }: Props) {
  const trimmed = value.trim();
  const parsed = /^\d+$/.test(trimmed) ? Number(trimmed) : NaN;
  const showPreview = Number.isSafeInteger(parsed) && parsed > 0;

  function addDelta(delta: number) {
    const current = /^\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed)) ? Number(trimmed) : 0;
    onChange(String(current + delta));
  }

  return (
    <div className="amount-field">
      <label className="field">
        <span>{label}</span>
        <input
          autoFocus={autoFocus}
          required={required}
          type="number"
          inputMode="numeric"
          min={min}
          step="1"
          placeholder={placeholder}
          value={value}
          onChange={e => onChange(e.target.value)}
        />
      </label>
      {(showPreview || showQuick) && (
        <div className="amount-assist">
          {showPreview && <span className="amount-preview" aria-live="polite">= {formatRupiah(parsed)}</span>}
          {showQuick && (
            <div className="quick-chips" role="group" aria-label={`Tambah cepat ${label}`}>
              {QUICK_STEPS.map(s => (
                <button key={s.delta} type="button" className="chip-button" onClick={() => addDelta(s.delta)}>
                  {s.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

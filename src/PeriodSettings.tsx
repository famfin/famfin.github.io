import { CalendarRange } from "lucide-react";
import { MAX_PERIOD_DAY, MIN_PERIOD_DAY } from "./dateUtils";
import { monthLabel } from "./budgetRules";

const DAYS = Array.from({ length: MAX_PERIOD_DAY - MIN_PERIOD_DAY + 1 }, (_, i) => MIN_PERIOD_DAY + i);

export function PeriodSettings({ startDay, currentKey, onChange }: { startDay: number; currentKey: string; onChange: (day: number) => void }) {
  return (
    <div className="panel protection">
      <div className="panel-heading"><div><h3>Periode keuangan</h3><p>Atur tanggal mulai periode, misalnya tanggal gajian</p></div></div>
      <div className="status-row">
        <div className="status-icon ok"><CalendarRange size={18} /></div>
        <div className="status-text">
          <strong>{startDay === 1 ? "Bulan kalender biasa (tanggal 1)" : `Periode mulai tanggal ${startDay} tiap bulan`}</strong>
          <small>Periode sekarang: {monthLabel(currentKey)}. Dashboard, anggaran, dan laporan mengikuti periode ini. Transaksi dan saldo rekening tidak berubah.</small>
          <small>Periode diberi nama sesuai bulan tempat ia berakhir: 25 Nov – 24 Des = periode Desember.</small>
        </div>
      </div>
      <label className="field period-field">
        <span>Mulai tanggal</span>
        <select value={startDay} onChange={e => onChange(Number(e.target.value))}>
          {DAYS.map(d => <option key={d} value={d}>{d === 1 ? "1 (bulan kalender)" : d}</option>)}
        </select>
      </label>
    </div>
  );
}

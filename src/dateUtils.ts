import { format } from "date-fns";

// Selalu pakai zona waktu lokal perangkat (bukan UTC).
// toISOString() mengembalikan UTC, sehingga di WIB (UTC+7) tanggal/bulan bisa
// meleset antara pukul 00:00-06:59.
export const dateInputValue = (d: Date) => format(d, "yyyy-MM-dd");
export const todayLocal = () => dateInputValue(new Date());

// ---------- Periode keuangan ----------
// "Bulan" di seluruh app (dashboard, anggaran, laporan) = PERIODE yang dimulai tiap tanggal `startDay`.
// startDay = 1 -> bulan kalender biasa (perilaku lama). startDay = 25 -> 25 Nov s/d 24 Des = periode "2026-12".
// Kunci periode (yyyy-MM) memakai bulan tempat periode BERAKHIR, jadi untuk startDay = 1 hasilnya sama persis
// dengan bulan kalender dan data lama (anggaran per bulan) tetap cocok.
// Maksimal 28 supaya tanggal mulai selalu ada di semua bulan (termasuk Februari).
export const MIN_PERIOD_DAY = 1;
export const MAX_PERIOD_DAY = 28;
const PERIOD_START_KEY = "famfin_period_start_day";

export const isValidPeriodDay = (n: number) => Number.isInteger(n) && n >= MIN_PERIOD_DAY && n <= MAX_PERIOD_DAY;

function readStartDay(): number {
  try {
    const n = Number(localStorage.getItem(PERIOD_START_KEY));
    return isValidPeriodDay(n) ? n : 1;
  } catch { return 1; }
}

let currentStartDay = readStartDay();

export const getPeriodStartDay = () => currentStartDay;

/** Simpan tanggal mulai periode. Angka di luar 1-28 ditolak (return false), setting tidak berubah. */
export function setPeriodStartDay(n: number): boolean {
  if (!isValidPeriodDay(n)) return false;
  currentStartDay = n;
  try { localStorage.setItem(PERIOD_START_KEY, String(n)); } catch { /* abaikan: tetap berlaku selama sesi */ }
  return true;
}

/** Kunci periode (yyyy-MM) untuk sebuah tanggal. Tanggal >= startDay masuk periode bulan berikutnya. */
export function periodKeyLocal(d: Date, startDay: number = currentStartDay): string {
  const shift = startDay > 1 && d.getDate() >= startDay ? 1 : 0;
  return format(new Date(d.getFullYear(), d.getMonth() + shift, 1), "yyyy-MM");
}

/** Awal & akhir (inklusif, tanggal lokal) dari periode `key`. */
export function periodRange(key: string, startDay: number = currentStartDay): { start: Date; end: Date } {
  const [y, m] = key.split("-").map(Number);
  if (startDay <= 1) return { start: new Date(y, m - 1, 1), end: new Date(y, m, 0) };
  return { start: new Date(y, m - 2, startDay), end: new Date(y, m - 1, startDay - 1) };
}

// Nama lama dipertahankan supaya semua pemanggil otomatis ikut aturan periode.
export const monthKeyLocal = (d: Date) => periodKeyLocal(d);

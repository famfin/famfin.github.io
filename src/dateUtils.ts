import { format } from "date-fns";

// Selalu pakai zona waktu lokal perangkat (bukan UTC).
// toISOString() mengembalikan UTC, sehingga di WIB (UTC+7) tanggal/bulan bisa
// meleset antara pukul 00:00-06:59.
export const dateInputValue = (d: Date) => format(d, "yyyy-MM-dd");
export const todayLocal = () => dateInputValue(new Date());
export const monthKeyLocal = (d: Date) => format(d, "yyyy-MM");

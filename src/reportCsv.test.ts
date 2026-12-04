import { describe, expect, it } from "vitest";
import type { Category, Transaction } from "./db";
import { buildPeriodCsv } from "./reportCsv";

const cats: Category[] = [{ id: "c1", name: "Makan", type: "expense", isActive: true }];
const accs = [{ id: "a1", name: "BCA" }, { id: "a2", name: "Dompet" }];
const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, date: new Date(2026, 10, 15, 12), type: "expense", amount: 1000, accountId: "a1", categoryId: "c1",
  description: id, createdAt: new Date(2026, 10, 15), updatedAt: new Date(), ...over
});

describe("buildPeriodCsv", () => {
  it("header, urut tanggal, hanya periode itu, tanpa sampah; transfer punya rekening tujuan; nominal angka polos", () => {
    const csv = buildPeriodCsv("2026-11", cats, accs, [
      tx("kedua", { date: new Date(2026, 10, 20), amount: 25000 }),
      tx("pertama", { date: new Date(2026, 10, 2), type: "income", categoryId: undefined, accountId: "a2", amount: 5000000 }),
      tx("pindah", { date: new Date(2026, 10, 3), type: "transfer", categoryId: undefined, toAccountId: "a2", amount: 100000 }),
      tx("sampah", { deletedAt: new Date() }),
      tx("bulan-lain", { date: new Date(2026, 9, 31) })
    ]).split("\r\n");
    expect(lines(csv)).toEqual([
      "Tanggal;Jenis;Kategori;Rekening;Rekening tujuan;Keterangan;Nominal",
      "2026-11-02;Pemasukan;;Dompet;;pertama;5000000",
      "2026-11-03;Transfer;;BCA;Dompet;pindah;100000",
      "2026-11-20;Pengeluaran;Makan;BCA;;kedua;25000"
    ]);
    expect(csv[csv.length - 1]).toBe(""); // diakhiri baris baru
  });

  it("escape titik koma/kutip/baris baru, dan awalan rumus (= + - @) dinetralkan", () => {
    const csv = buildPeriodCsv("2026-11", cats, accs, [
      tx("a", { description: 'beli "kopi"; enak' }),
      tx("b", { description: "=HYPERLINK(\"x\")" }),
      tx("c", { description: "-5 ribu" }),
      tx("d", { description: "baris1\nbaris2" })
    ]);
    expect(csv).toContain(';"beli ""kopi""; enak";');
    expect(csv).toContain(";\"'=HYPERLINK(\"\"x\"\")\";");
    expect(csv).toContain(";'-5 ribu;");
    expect(csv).toContain(';"baris1\nbaris2";');
  });
});

function lines(csvLines: string[]) { return csvLines.filter(l => l !== ""); }

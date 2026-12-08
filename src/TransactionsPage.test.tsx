import { describe, expect, it, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TransactionsPage } from "./TransactionsPage";
import type { Account, Category, Transaction } from "./db";
import { TX_PAGE_SIZE } from "./transactionFilter";

const accounts: Account[] = [
  { id: "a1", name: "BCA Gaji", type: "bank", initialBalance: 0, isActive: true, createdAt: new Date(2026, 0, 1) },
  { id: "a2", name: "Dompet Tunai", type: "cash", initialBalance: 0, isActive: true, createdAt: new Date(2026, 0, 1) }
];
const categories: Category[] = [
  { id: "c-food", name: "Makan", type: "expense", isActive: true },
  { id: "c-pay", name: "Gaji", type: "income", isActive: true }
];
const mk = (i: number, o: Partial<Transaction> = {}): Transaction => ({
  id: `t${i}`, date: new Date(2026, 10, 15, 12, 0, 0, 0 - i), type: "expense", amount: 1000 + i, accountId: "a1", categoryId: "c-food",
  description: `item ${i}`, createdAt: new Date(), updatedAt: new Date(), ...o
});

function setup(live: Transaction[], extra: Partial<Parameters<typeof TransactionsPage>[0]> = {}) {
  const props = {
    live, trash: [], accounts, categories, showTrash: false, periodKey: "2026-11", periodLabel: "Bulan ini",
    onShowTrash: vi.fn(), onAdd: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onRestore: vi.fn(), onPurge: vi.fn(), onEmptyTrash: vi.fn(), ...extra
  };
  render(<TransactionsPage {...props} />);
  return props;
}
const rowCount = () => document.querySelectorAll("tbody tr").length;

describe("TransactionsPage: cari & filter", () => {
  it("tanpa filter: tampil jumlah total, tanpa tombol Reset", () => {
    setup([mk(1), mk(2)]);
    expect(screen.getByText("2 transaksi")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reset/ })).toBeNull();
  });

  it("pencarian menyaring baris, menampilkan 'X dari Y' + total masuk/keluar, dan Reset mengembalikan semua", async () => {
    const user = userEvent.setup();
    setup([mk(1, { description: "Nasi Padang", amount: 25000 }), mk(2, { description: "Bensin", amount: 75000 }), mk(3, { type: "income", categoryId: "c-pay", description: "Gaji", amount: 5000000 })]);
    await user.type(screen.getByLabelText("Cari transaksi"), "nasi");
    expect(rowCount()).toBe(1);
    const result = screen.getByText(/Menampilkan 1 dari 3 transaksi/);
    expect(result.textContent).toMatch(/Masuk\s+Rp\s?0/);
    expect(result.textContent).toMatch(/Keluar\s+Rp\s?25\.000/);

    await user.click(screen.getByRole("button", { name: /Reset/ }));
    expect(rowCount()).toBe(3);
    expect((screen.getByLabelText("Cari transaksi") as HTMLInputElement).value).toBe("");
  });

  it("tidak ada yang cocok: pesan kosong khusus filter, bukan 'Belum ada transaksi'", async () => {
    const user = userEvent.setup();
    setup([mk(1)]);
    await user.type(screen.getByLabelText("Cari transaksi"), "zzz");
    expect(screen.getByText("Tidak ada transaksi yang cocok dengan filter.")).toBeTruthy();
    expect(screen.queryByText("Belum ada transaksi.")).toBeNull();
  });

  it("tanpa data sama sekali: 'Belum ada transaksi.'", () => {
    setup([]);
    expect(screen.getByText("Belum ada transaksi.")).toBeTruthy();
  });

  it("filter lanjutan: tersembunyi dulu; jenis menyempitkan pilihan kategori; badge menghitung filter aktif", async () => {
    const user = userEvent.setup();
    setup([mk(1), mk(2, { type: "income", categoryId: "c-pay", description: "gajian" })]);
    expect(screen.queryByLabelText("Filter jenis")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.selectOptions(screen.getByLabelText("Filter jenis"), "income");
    expect(rowCount()).toBe(1);
    const cats = within(screen.getByLabelText("Filter kategori")).getAllByRole("option").map(o => o.textContent);
    expect(cats).toEqual(["Semua kategori", "Gaji"]);
    expect(screen.getByRole("button", { name: /^Filter \(1\)/ })).toBeTruthy();
  });

  it("ganti jenis membuang kategori yang tidak cocok lagi; transfer mengunci kategori", async () => {
    const user = userEvent.setup();
    setup([mk(1)]);
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.selectOptions(screen.getByLabelText("Filter kategori"), "c-food");
    await user.selectOptions(screen.getByLabelText("Filter jenis"), "income");
    expect((screen.getByLabelText("Filter kategori") as HTMLSelectElement).value).toBe("");
    await user.selectOptions(screen.getByLabelText("Filter jenis"), "transfer");
    expect((screen.getByLabelText("Filter kategori") as HTMLSelectElement).disabled).toBe(true);
  });

  it("rentang tanggal terbalik: ada peringatan dan daftar kosong", async () => {
    const user = userEvent.setup();
    setup([mk(1)]);
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    fireEvent.change(screen.getByLabelText("Dari tanggal"), { target: { value: "2026-11-20" } });
    fireEvent.change(screen.getByLabelText("Sampai tanggal"), { target: { value: "2026-11-01" } });
    expect(screen.getByRole("alert").textContent).toMatch(/lebih awal/);
    expect(rowCount()).toBe(0);
  });

  it("tombol periode mengisi tanggal awal & akhir periode berjalan", async () => {
    const user = userEvent.setup();
    setup([mk(1)], { periodKey: "2026-11", periodLabel: "Bulan ini" });
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.click(screen.getByRole("button", { name: "Bulan ini" }));
    expect((screen.getByLabelText("Dari tanggal") as HTMLInputElement).value).toBe("2026-11-01");
    expect((screen.getByLabelText("Sampai tanggal") as HTMLInputElement).value).toBe("2026-11-30");
  });
});

describe("TransactionsPage: pagination", () => {
  const many = Array.from({ length: TX_PAGE_SIZE * 2 + 10 }, (_, i) => mk(i + 1));

  it(`menampilkan ${TX_PAGE_SIZE} baris dulu, lalu bertambah per klik sampai habis`, async () => {
    const user = userEvent.setup();
    setup(many);
    expect(rowCount()).toBe(TX_PAGE_SIZE);
    await user.click(screen.getByRole("button", { name: `Tampilkan ${TX_PAGE_SIZE} lagi (sisa ${TX_PAGE_SIZE + 10})` }));
    expect(rowCount()).toBe(TX_PAGE_SIZE * 2);
    await user.click(screen.getByRole("button", { name: "Tampilkan 10 lagi (sisa 10)" }));
    expect(rowCount()).toBe(many.length);
    expect(screen.queryByRole("button", { name: /Tampilkan .* lagi/ })).toBeNull();
  });

  it("mengubah filter mengembalikan ke halaman pertama", async () => {
    const user = userEvent.setup();
    setup(many);
    await user.click(screen.getByRole("button", { name: /Tampilkan .* lagi/ }));
    expect(rowCount()).toBe(TX_PAGE_SIZE * 2);
    await user.type(screen.getByLabelText("Cari transaksi"), "item");
    expect(rowCount()).toBe(TX_PAGE_SIZE);
  });
});

describe("TransactionsPage: aksi & sampah", () => {
  it("Tambah dan Sampah memanggil handler; mode sampah tidak menampilkan filter", async () => {
    const user = userEvent.setup();
    const props = setup([mk(1)], { trash: [mk(9)] });
    await user.click(screen.getByRole("button", { name: /Tambah/ }));
    expect(props.onAdd).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Sampah \(1\)/ }));
    expect(props.onShowTrash).toHaveBeenCalledWith(true);
  });

  it("showTrash: tampil sampah, tanpa kotak pencarian", () => {
    setup([mk(1)], { trash: [mk(9)], showTrash: true });
    expect(screen.getByRole("heading", { level: 2, name: "Sampah transaksi" })).toBeTruthy();
    expect(screen.queryByLabelText("Cari transaksi")).toBeNull();
    expect(rowCount()).toBe(1);
  });
});

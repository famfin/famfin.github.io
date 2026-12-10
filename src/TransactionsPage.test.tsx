import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TransactionsPage } from "./TransactionsPage";
import type { Account, Category, Transaction } from "./db";
import { EMPTY_FILTER, TX_PAGE_SIZE, type TxFilter } from "./transactionFilter";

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

type PageProps = Parameters<typeof TransactionsPage>[0];
type Extra = Partial<Omit<PageProps, "filter" | "onFilterChange">> & { initialFilter?: TxFilter };

/** Meniru App: filter dipegang di luar halaman supaya bertahan kalau halaman dibuka lagi. */
function Harness({ initialFilter, ...rest }: Omit<PageProps, "filter" | "onFilterChange"> & { initialFilter?: TxFilter }) {
  const [filter, setFilter] = useState<TxFilter>(initialFilter ?? EMPTY_FILTER);
  return <TransactionsPage {...rest} filter={filter} onFilterChange={setFilter} />;
}

function setup(live: Transaction[], extra: Extra = {}) {
  const props = {
    live, trash: [], accounts, categories, showTrash: false, periodKey: "2026-11", periodLabel: "Bulan ini",
    onShowTrash: vi.fn(), onAdd: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onRestore: vi.fn(), onPurge: vi.fn(), onEmptyTrash: vi.fn(), ...extra
  };
  const view = render(<Harness {...props} />);
  return { ...props, view };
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

  it("showTrash: tampil sampah lengkap dengan kotak pencarian", () => {
    setup([mk(1)], { trash: [mk(9)], showTrash: true });
    expect(screen.getByRole("heading", { level: 2, name: "Sampah transaksi" })).toBeTruthy();
    expect(screen.getByLabelText("Cari transaksi")).toBeTruthy();
    expect(screen.getByText("1 transaksi di sampah")).toBeTruthy();
    expect(rowCount()).toBe(1);
  });
});

describe("TransactionsPage: filter di Sampah dan filter yang bertahan", () => {
  const trash = [mk(1, { description: "kopi lama" }), mk(2, { description: "bakso lama" }), mk(3, { description: "bensin lama", type: "income", categoryId: "c-pay" })];

  it("filter berlaku di Sampah (cari, jenis) dan ringkasan menyebut sampah, tanpa total masuk/keluar", async () => {
    const user = userEvent.setup();
    setup([mk(10)], { trash, showTrash: true });
    await user.type(screen.getByLabelText("Cari transaksi"), "bakso");
    expect(rowCount()).toBe(1);
    const line = screen.getByText(/Menampilkan 1 dari 3 transaksi di sampah/);
    expect(line.textContent).not.toMatch(/Masuk|Keluar/);
    await user.click(screen.getByRole("button", { name: /Reset/ }));
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.selectOptions(screen.getByLabelText("Filter jenis"), "income");
    expect(rowCount()).toBe(1);
  });

  it("Sampah: tidak ada yang cocok -> pesan khusus; pagination juga berlaku", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: TX_PAGE_SIZE + 5 }, (_, i) => mk(i + 1));
    setup([], { trash: many, showTrash: true });
    expect(rowCount()).toBe(TX_PAGE_SIZE);
    await user.click(screen.getByRole("button", { name: `Tampilkan 5 lagi (sisa 5)` }));
    expect(rowCount()).toBe(TX_PAGE_SIZE + 5);
    await user.type(screen.getByLabelText("Cari transaksi"), "zzz");
    expect(screen.getByText("Tidak ada transaksi di sampah yang cocok dengan filter.")).toBeTruthy();
  });

  it("'Kosongkan sampah' memberi tahu kalau yang dikosongkan SEMUA sampah, bukan hanya hasil filter", async () => {
    const user = userEvent.setup();
    const p = setup([], { trash, showTrash: true });
    expect(screen.getByRole("button", { name: /^Kosongkan sampah$/ })).toBeTruthy();
    await user.type(screen.getByLabelText("Cari transaksi"), "kopi");
    const btn = screen.getByRole("button", { name: /Kosongkan semua sampah/ });
    await user.click(btn);
    expect(p.onEmptyTrash).toHaveBeenCalledTimes(1);
  });

  it("filter lanjutan yang masih aktif membuat panelnya langsung terbuka saat halaman dibuka lagi", () => {
    setup([mk(1), mk(2, { type: "income", categoryId: "c-pay" })], { initialFilter: { ...EMPTY_FILTER, type: "income" } });
    expect((screen.getByLabelText("Filter jenis") as HTMLSelectElement).value).toBe("income");
    expect(rowCount()).toBe(1);
    expect(screen.getByRole("button", { name: /^Filter \(1\)/ })).toBeTruthy();
  });

  it("hanya pencarian teks aktif: panel lanjutan tetap tertutup", () => {
    setup([mk(1)], { initialFilter: { ...EMPTY_FILTER, query: "item" } });
    expect(screen.queryByLabelText("Filter jenis")).toBeNull();
    expect((screen.getByLabelText("Cari transaksi") as HTMLInputElement).value).toBe("item");
  });
});

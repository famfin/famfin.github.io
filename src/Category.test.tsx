import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type Transaction } from "./db";
import { monthKeyLocal } from "./dateUtils";

type User = ReturnType<typeof userEvent.setup>;
const NOW = new Date();

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openCategories(user: User) {
  await user.click(screen.getByRole("button", { name: "Kategori" }));
  await screen.findByRole("group", { name: "Kategori Pengeluaran" });
}
async function addCategory(user: User, type: "pengeluaran" | "pemasukan", name: string) {
  await user.click(screen.getByRole("button", { name: `Tambah kategori ${type}` }));
  const form = await screen.findByRole("form", { name: "Tambah kategori" });
  await user.type(within(form).getByLabelText("Nama kategori"), name);
  await user.click(within(form).getByRole("button", { name: "Tambah kategori" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Tambah kategori" })).toBeNull());
}
const spend = (id: string, categoryId: string): Transaction => ({ id, date: NOW, type: "expense", amount: 5000, accountId: "cash", categoryId, description: id, createdAt: NOW, updatedAt: NOW });

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  await seedDatabase();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("halaman Kategori", () => {
  it("tambah kategori sendiri -> muncul di daftar dan di dropdown transaksi", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openCategories(user);
    await addCategory(user, "pengeluaran", "Pulsa & Internet");
    expect(await screen.findByText("Pulsa & Internet")).toBeTruthy();
    expect((await db.categories.toArray()).some(c => c.name === "Pulsa & Internet" && c.type === "expense" && c.isActive)).toBe(true);

    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    expect(within(within(form).getByLabelText("Kategori")).getByRole("option", { name: "Pulsa & Internet" })).toBeTruthy();
  });

  it("nama ganda ditolak dengan pesan jelas", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openCategories(user);
    await user.click(screen.getByRole("button", { name: "Tambah kategori pengeluaran" }));
    const form = await screen.findByRole("form", { name: "Tambah kategori" });
    await user.type(within(form).getByLabelText("Nama kategori"), "makan");
    await user.click(within(form).getByRole("button", { name: "Tambah kategori" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Sudah ada kategori/);
    expect((await db.categories.toArray()).filter(c => c.name.toLowerCase() === "makan")).toHaveLength(1);
  });

  it("ganti nama: transaksi lama ikut memakai nama baru", async () => {
    const user = userEvent.setup();
    await db.transactions.add(spend("t1", "exp-1"));
    await renderApp();
    await openCategories(user);
    await user.click(screen.getByRole("button", { name: "Ubah nama kategori Makan" }));
    const form = await screen.findByRole("form", { name: "Ubah kategori" });
    const input = within(form).getByLabelText("Nama kategori");
    await user.clear(input);
    await user.type(input, "Makan Luar");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    expect(await screen.findByText("Makan Luar")).toBeTruthy();
    expect((await db.categories.get("exp-1"))?.name).toBe("Makan Luar");
    expect((await db.transactions.get("t1"))?.categoryId).toBe("exp-1");
  });

  it("kategori yang sudah dipakai tidak bisa dihapus, hanya diarsipkan; arsip hilang dari dropdown tapi bisa diaktifkan lagi", async () => {
    const user = userEvent.setup();
    await db.transactions.add(spend("t1", "exp-1"));
    await renderApp();
    await openCategories(user);

    await user.click(screen.getByRole("button", { name: "Hapus kategori Makan" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/Arsipkan saja/);
    expect(await db.categories.get("exp-1")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Arsipkan kategori Makan" }));
    expect(await screen.findByRole("button", { name: "Aktifkan kategori Makan" })).toBeTruthy();
    expect((await db.categories.get("exp-1"))?.isActive).toBe(false);
    expect((await db.transactions.get("t1"))?.categoryId).toBe("exp-1");

    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    expect(within(within(form).getByLabelText("Kategori")).queryByRole("option", { name: "Makan" })).toBeNull();
    await user.click(within(form).getByRole("button", { name: "Tutup" }));

    await user.click(screen.getByRole("button", { name: "Aktifkan kategori Makan" }));
    await waitFor(async () => expect((await db.categories.get("exp-1"))?.isActive).toBe(true));
  });

  it("kategori yang belum dipakai bisa dihapus permanen dan bisa diurungkan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openCategories(user);
    await addCategory(user, "pemasukan", "Hadiah");
    await user.click(await screen.findByRole("button", { name: "Hapus kategori Hadiah" }));
    await waitFor(async () => expect((await db.categories.toArray()).some(c => c.name === "Hadiah")).toBe(false));
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(async () => expect((await db.categories.toArray()).some(c => c.name === "Hadiah")).toBe(true));
  });
});

describe("tambah kategori langsung dari form", () => {
  it("form transaksi: kategori baru langsung terpilih dan transaksi tersimpan dengannya", async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    await user.type(within(form).getByLabelText("Nominal (Rp)"), "75000");
    await user.click(within(form).getByRole("button", { name: "+ Kategori baru" }));
    const cform = await screen.findByRole("form", { name: "Tambah kategori" });
    await user.type(within(cform).getByLabelText("Nama kategori"), "Zakat");
    await user.click(within(cform).getByRole("button", { name: "Tambah kategori" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Tambah kategori" })).toBeNull());
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Zakat");
    await user.click(within(form).getByRole("button", { name: /Simpan/ }));
    await waitFor(async () => {
      const z = (await db.categories.toArray()).find(c => c.name === "Zakat");
      const txs = await db.transactions.toArray();
      expect(z && txs.some(t => t.categoryId === z.id && t.amount === 75000)).toBe(true);
    });
  });

  it("form anggaran: kategori baru langsung terpilih", async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole("button", { name: "Anggaran" }));
    await screen.findByText("Anggaran bulanan");
    await user.click(screen.getAllByRole("button", { name: "Tambah anggaran" })[0]);
    const form = await screen.findByRole("form", { name: "Tambah anggaran" });
    await user.click(within(form).getByRole("button", { name: "+ Kategori baru" }));
    const cform = await screen.findByRole("form", { name: "Tambah kategori" });
    await user.type(within(cform).getByLabelText("Nama kategori"), "Arisan");
    await user.click(within(cform).getByRole("button", { name: "Tambah kategori" }));
    await waitFor(() => expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).selectedOptions[0]?.textContent).toBe("Arisan"));
    await user.type(within(form).getByLabelText("Batas anggaran (Rp)"), "300000");
    await user.click(within(form).getByRole("button", { name: "Tambah anggaran" }));
    await waitFor(async () => {
      const a = (await db.categories.toArray()).find(c => c.name === "Arisan");
      const items = await db.budgetItems.toArray();
      expect(a && items.some(i => i.categoryId === a.id && i.limit === 300000 && i.month === monthKeyLocal(NOW))).toBe(true);
    });
  });
});

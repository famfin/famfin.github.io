import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type Transaction } from "./db";
import { monthKeyLocal } from "./dateUtils";
import { shiftMonth, monthLabel } from "./budgetRules";

const NOW = new Date();
const THIS = monthKeyLocal(NOW);
const PREV = shiftMonth(THIS, -1);
const prevDate = (() => { const [y, m] = PREV.split("-").map(Number); return new Date(y, m - 1, 15, 12); })();
const rp = (n: number) => new RegExp(`Rp\\s*${n.toLocaleString("id-ID")}`);

type User = ReturnType<typeof userEvent.setup>;

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openBudgets(user: User) {
  await user.click(screen.getByRole("button", { name: "Anggaran" }));
  await screen.findByText("Anggaran bulanan");
}
const spend = (id: string, categoryId: string, amount: number, over: Partial<Transaction> = {}): Transaction => ({
  id, date: NOW, type: "expense", amount, accountId: "cash", categoryId, description: id, createdAt: NOW, updatedAt: NOW, ...over
});
const row = (name: string) => screen.getByRole("group", { name: `Anggaran ${name}` });
// Cari kartu ringkasan lewat judulnya saja ("Melebihi" juga muncul sebagai badge status di baris).
const card = (title: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".summary-card")).find(c => c.querySelector(".card-top span")?.textContent === title);
  if (!found) throw new Error(`Kartu "${title}" tidak ditemukan`);
  return found;
};

async function addBudget(user: User, categoryName: string, limit: string) {
  await user.click(screen.getAllByRole("button", { name: "Tambah anggaran" })[0]);
  const form = await screen.findByRole("form", { name: "Tambah anggaran" });
  await user.selectOptions(within(form).getByLabelText("Kategori"), categoryName);
  await user.type(within(form).getByLabelText("Batas anggaran (Rp)"), limit);
  await user.click(within(form).getByRole("button", { name: "Tambah anggaran" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Tambah anggaran" })).toBeNull());
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  localStorage.clear();
  await seedDatabase();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("halaman Anggaran", () => {
  it("kosong -> tambah anggaran -> baris, persen, status, dan kartu ringkasan sesuai realisasi", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([spend("t1", "exp-1", 60_000), spend("t2", "exp-1", 25_000)]);
    await renderApp();
    await openBudgets(user);
    expect(await screen.findByText(`Belum ada anggaran untuk ${monthLabel(THIS)}.`)).toBeTruthy();

    await addBudget(user, "Makan", "100000");
    const r = await waitFor(() => row("Makan"));
    expect(r.textContent).toMatch(/Rp\s*85\.000 dari Rp\s*100\.000 · 85%/);
    expect(r.textContent).toMatch(/Hampir habis/);
    expect(r.textContent).toMatch(/Sisa Rp\s*15\.000/);
    expect(within(r).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("85");

    expect(card("Total anggaran").textContent).toMatch(rp(100_000));
    expect(card("Terpakai").textContent).toMatch(rp(85_000));
    expect(card("Terpakai").textContent).toMatch(/85% dari anggaran/);
    expect(card("Sisa").textContent).toMatch(rp(15_000));
    expect(await db.budgetItems.count()).toBe(1);
  });

  it("melebihi anggaran: persen > 100, bar dibatasi 100, label 'Melebihi'", async () => {
    const user = userEvent.setup();
    await db.transactions.add(spend("t1", "exp-1", 85_000));
    await renderApp();
    await openBudgets(user);
    await addBudget(user, "Makan", "50000");
    const r = await waitFor(() => row("Makan"));
    expect(r.textContent).toMatch(/170%/);
    expect(r.textContent).toMatch(/Melebihi/);
    expect(r.textContent).toMatch(/Lebih Rp\s*35\.000/);
    expect(within(r).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    expect(card("Melebihi").textContent).toMatch(rp(35_000));
  });

  it("transaksi di sampah dan pemasukan tidak dihitung ke realisasi", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([
      spend("ok", "exp-1", 10_000),
      spend("sampah", "exp-1", 500_000, { deletedAt: NOW }),
      spend("gaji", "exp-1", 500_000, { type: "income" })
    ]);
    await renderApp();
    await openBudgets(user);
    await addBudget(user, "Makan", "100000");
    expect((await waitFor(() => row("Makan"))).textContent).toMatch(/Rp\s*10\.000 dari/);
  });

  it("ubah batas: kategori terkunci, form terisi, hasil langsung berubah, tetap satu baris di DB", async () => {
    const user = userEvent.setup();
    await db.transactions.add(spend("t1", "exp-1", 85_000));
    await db.budgetItems.add({ id: "b", month: THIS, categoryId: "exp-1", limit: 100_000 });
    await renderApp();
    await openBudgets(user);
    await user.click(await screen.findByRole("button", { name: "Ubah anggaran Makan" }));
    const form = await screen.findByRole("form", { name: "Ubah anggaran" });
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).disabled).toBe(true);
    const limit = within(form).getByLabelText("Batas anggaran (Rp)") as HTMLInputElement;
    expect(limit.value).toBe("100000");
    await user.clear(limit);
    await user.type(limit, "200000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(row("Makan").textContent).toMatch(/43%/));
    expect(row("Makan").textContent).toMatch(/Aman/);
    expect(await db.budgetItems.count()).toBe(1);
    expect((await db.budgetItems.get("b"))!.limit).toBe(200_000);
  });

  it("validasi di dalam modal: batas 0 ditolak, tidak ada yang tersimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openBudgets(user);
    await user.click(screen.getAllByRole("button", { name: "Tambah anggaran" })[0]);
    const form = await screen.findByRole("form", { name: "Tambah anggaran" });
    fireEvent.change(within(form).getByLabelText("Batas anggaran (Rp)"), { target: { value: "0" } });
    fireEvent.submit(form); // melewati validasi native untuk menguji validasi aplikasi
    expect((await within(form).findByRole("alert")).textContent).toMatch(/bilangan bulat rupiah lebih dari 0/);
    expect(await db.budgetItems.count()).toBe(0);
  });

  it("pilihan kategori di form 'tambah' hanya yang belum punya anggaran bulan ini", async () => {
    const user = userEvent.setup();
    await db.budgetItems.add({ id: "b", month: THIS, categoryId: "exp-1", limit: 1000 });
    await db.budgetItems.add({ id: "lain", month: PREV, categoryId: "exp-2", limit: 1000 }); // bulan lain tidak menghalangi
    await renderApp();
    await openBudgets(user);
    await user.click(screen.getAllByRole("button", { name: "Tambah anggaran" })[0]);
    const form = await screen.findByRole("form", { name: "Tambah anggaran" });
    const options = within(within(form).getByLabelText("Kategori")).getAllByRole("option").map(o => o.textContent);
    expect(options).toHaveLength(8); // 9 kategori pengeluaran - Makan
    expect(options).not.toContain("Makan");
    expect(options).toContain("Transportasi");
  });

  it("hapus anggaran + Urungkan; Urungkan ditolak kalau kategori itu sudah dibuat ulang", async () => {
    const user = userEvent.setup();
    await db.budgetItems.add({ id: "b", month: THIS, categoryId: "exp-1", limit: 100_000 });
    await renderApp();
    await openBudgets(user);

    await user.click(await screen.findByRole("button", { name: "Hapus anggaran Makan" }));
    await screen.findByText(`Belum ada anggaran untuk ${monthLabel(THIS)}.`);
    expect(await db.budgetItems.count()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    expect((await screen.findByRole("group", { name: "Anggaran Makan" })).textContent).toMatch(rp(100_000));

    // hapus lagi, lalu kategori yang sama dibuat ulang dari "perangkat/tab lain"
    await user.click(screen.getByRole("button", { name: "Hapus anggaran Makan" }));
    await screen.findByText(`Belum ada anggaran untuk ${monthLabel(THIS)}.`);
    const undo = screen.getByRole("button", { name: "Urungkan" });
    await db.budgetItems.add({ id: "baru", month: THIS, categoryId: "exp-1", limit: 7_000 });
    await user.click(undo);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/sudah punya anggaran baru/));
    const all = await db.budgetItems.toArray();
    expect(all.map(b => [b.id, b.limit])).toEqual([["baru", 7_000]]);
  });

  it("navigasi bulan: realisasi dihitung per bulan, 'Kembali ke bulan ini' muncul hanya saat bukan bulan ini", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([spend("lalu", "exp-1", 40_000, { date: prevDate }), spend("kini", "exp-1", 5_000)]);
    await db.budgetItems.bulkAdd([
      { id: "p", month: PREV, categoryId: "exp-1", limit: 100_000 },
      { id: "c", month: THIS, categoryId: "exp-1", limit: 100_000 }
    ]);
    await renderApp();
    await openBudgets(user);
    expect(screen.getByText(monthLabel(THIS))).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kembali ke bulan ini" })).toBeNull();
    expect((await screen.findByRole("group", { name: "Anggaran Makan" })).textContent).toMatch(/Rp\s*5\.000 dari/);

    await user.click(screen.getByRole("button", { name: "Bulan sebelumnya" }));
    expect(await screen.findByText(monthLabel(PREV))).toBeTruthy();
    expect(row("Makan").textContent).toMatch(/Rp\s*40\.000 dari/);

    await user.click(screen.getByRole("button", { name: "Kembali ke bulan ini" }));
    expect(await screen.findByText(monthLabel(THIS))).toBeTruthy();
    expect(row("Makan").textContent).toMatch(/Rp\s*5\.000 dari/);

    await user.click(screen.getByRole("button", { name: "Bulan berikutnya" }));
    await screen.findByText(`Belum ada anggaran untuk ${monthLabel(shiftMonth(THIS, 1))}.`);
  });

  it("salin dari bulan lalu: hanya kategori yang belum ada, tidak menimpa; tombol hilang setelahnya", async () => {
    const user = userEvent.setup();
    await db.budgetItems.bulkAdd([
      { id: "p1", month: PREV, categoryId: "exp-1", limit: 300_000 },
      { id: "p2", month: PREV, categoryId: "exp-2", limit: 999_000 },
      { id: "c2", month: THIS, categoryId: "exp-2", limit: 50_000 } // sudah ada di bulan ini
    ]);
    await renderApp();
    await openBudgets(user);
    const copyBtn = await screen.findByRole("button", { name: `Salin dari ${monthLabel(PREV)}` });
    await user.click(copyBtn);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(new RegExp(`1 anggaran disalin dari ${monthLabel(PREV)}`)));
    expect((await screen.findByRole("group", { name: "Anggaran Makan" })).textContent).toMatch(rp(300_000));
    expect(row("Transportasi").textContent).toMatch(rp(50_000)); // tidak ditimpa 999.000
    expect(await db.budgetItems.count()).toBe(4);
    expect(screen.queryByRole("button", { name: `Salin dari ${monthLabel(PREV)}` })).toBeNull();
    expect((await db.budgetItems.where("month").equals(PREV).toArray())).toHaveLength(2); // bulan lalu utuh
  });

  it("pengeluaran di luar anggaran: tampil, masuk kartu, dan 'Atur anggaran' membuka form terisi kategorinya", async () => {
    const user = userEvent.setup();
    await db.transactions.bulkAdd([spend("t1", "exp-2", 25_000), spend("t2", "exp-1", 10_000)]);
    await db.budgetItems.add({ id: "b", month: THIS, categoryId: "exp-1", limit: 100_000 });
    await renderApp();
    await openBudgets(user);
    const section = (await screen.findByText("Pengeluaran di luar anggaran")).closest(".unbudgeted") as HTMLElement;
    expect(section.textContent).toMatch(/Transportasi/);
    expect(section.textContent).toMatch(rp(25_000));
    expect(card("Di luar anggaran").textContent).toMatch(rp(25_000));
    expect(card("Terpakai").textContent).toMatch(rp(10_000)); // total terpakai hanya kategori beranggaran

    await user.click(within(section).getByRole("button", { name: "Atur anggaran Transportasi" }));
    const form = await screen.findByRole("form", { name: "Tambah anggaran" });
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).value).toBe("exp-2");
    await user.type(within(form).getByLabelText("Batas anggaran (Rp)"), "30000");
    await user.click(within(form).getByRole("button", { name: "Tambah anggaran" }));
    expect((await screen.findByRole("group", { name: "Anggaran Transportasi" })).textContent).toMatch(/83%/);
    await waitFor(() => expect(screen.queryByText("Pengeluaran di luar anggaran")).toBeNull());
  });

  it("tombol 'Tambah anggaran' nonaktif kalau semua kategori pengeluaran sudah punya anggaran", async () => {
    const user = userEvent.setup();
    const expense = (await db.categories.toArray()).filter(c => c.type === "expense");
    await db.budgetItems.bulkAdd(expense.map((c, i) => ({ id: `b${i}`, month: THIS, categoryId: c.id, limit: 1000 })));
    await renderApp();
    await openBudgets(user);
    await screen.findByRole("group", { name: "Anggaran Makan" });
    expect((screen.getByRole("button", { name: "Tambah anggaran" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

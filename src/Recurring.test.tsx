import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addDays } from "date-fns";
import App from "./App";
import { db, seedDatabase, type RecurringRule } from "./db";
import { dateInputValue, todayLocal } from "./dateUtils";
import { occurrence, parseDateKey } from "./recurringRules";

const TODAY = todayLocal();
const inDays = (n: number) => dateInputValue(addDays(parseDateKey(TODAY), n));
const rp = (n: number) => new RegExp(`Rp\\s*${n.toLocaleString("id-ID")}`);
type User = ReturnType<typeof userEvent.setup>;

const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1", name: "Listrik", amount: 450_000, categoryId: "exp-4", accountId: "bank", frequency: "monthly",
  anchorDate: inDays(2), nextDueDate: inDays(2), isActive: true, ...over
});

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openBills(user: User) {
  await user.click(screen.getByRole("button", { name: /^Tagihan/ }));
  await screen.findByRole("heading", { level: 2, name: "Tagihan rutin" });
}
const group = (name: string) => screen.getByRole("group", { name: `Tagihan ${name}` });
const badge = () => document.querySelector(".nav-badge");
const card = (title: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".summary-card")).find(c => c.querySelector(".card-top span")?.textContent === title);
  if (!found) throw new Error(`Kartu "${title}" tidak ditemukan`);
  return found;
};
const totalBalance = (c: HTMLElement) => c.querySelector(".balance-card strong")!.textContent!;

async function openPayFromBills(user: User, name = "Listrik") {
  await user.click(await screen.findByRole("button", { name: `Bayar ${name}` }));
  return screen.findByRole("form", { name: "Bayar tagihan" });
}

beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); await seedDatabase(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("halaman Tagihan: tambah & validasi", () => {
  it("kosong -> tambah tagihan lewat form -> baris, status 'Segera', lencana menu, jadwal tersimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openBills(user);
    expect(await screen.findByText(/Belum ada tagihan rutin/)).toBeTruthy();
    expect(badge()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Tambah tagihan" }));
    const form = await screen.findByRole("form", { name: "Tambah tagihan" });
    await user.type(within(form).getByLabelText("Nama tagihan"), "Listrik");
    await user.type(within(form).getByLabelText("Nominal perkiraan (Rp)"), "450000");
    await user.selectOptions(within(form).getByLabelText("Kategori"), "Tagihan Rumah");
    fireEvent.change(within(form).getByLabelText("Jatuh tempo berikutnya"), { target: { value: inDays(3) } });
    await user.click(within(form).getByRole("button", { name: "Tambah tagihan" }));

    const row = await waitFor(() => group("Listrik"));
    expect(row.textContent).toMatch(/Rp\s*450\.000 · Bulanan · Tagihan Rumah · Rekening Bank/);
    expect(row.textContent).toMatch(/Segera/);
    expect(row.textContent).toMatch(/3 hari lagi/);
    expect(row.textContent).toMatch(/Belum pernah dibayar/);
    const saved = (await db.recurringRules.toArray())[0];
    expect(saved).toMatchObject({ name: "Listrik", amount: 450_000, frequency: "monthly", anchorDate: inDays(3), nextDueDate: inDays(3), isActive: true });
    expect(badge()!.textContent).toBe("1");
    expect(card("7 hari ke depan").textContent).toMatch(rp(450_000));
  });

  it("nominal 0 ditolak di dalam modal; tidak ada yang tersimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openBills(user);
    await user.click(screen.getByRole("button", { name: "Tambah tagihan" }));
    const form = await screen.findByRole("form", { name: "Tambah tagihan" });
    await user.type(within(form).getByLabelText("Nama tagihan"), "Internet");
    fireEvent.change(within(form).getByLabelText("Nominal perkiraan (Rp)"), { target: { value: "0" } });
    fireEvent.submit(form); // lewati validasi native untuk menguji validasi aplikasi
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Nominal harus bilangan bulat/);
    expect(await db.recurringRules.count()).toBe(0);
  });
});

describe("bayar tagihan", () => {
  it("form bayar terisi, tanpa pilihan jenis; bayar dengan nominal berbeda -> transaksi + jadwal maju; saldo berkurang; Urungkan memulihkan", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule());
    const { container } = await renderApp();
    await openBills(user);

    const form = await openPayFromBills(user);
    expect(within(form).getByText(/Listrik · jatuh tempo/)).toBeTruthy();
    expect(within(form).queryByRole("button", { name: "Pengeluaran" })).toBeNull(); // jenis terkunci: expense
    const amount = within(form).getByLabelText("Nominal (Rp)") as HTMLInputElement;
    expect(amount.value).toBe("450000");
    expect((within(form).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("Listrik");
    expect((within(form).getByLabelText("Kategori") as HTMLSelectElement).value).toBe("exp-4");

    await user.clear(amount);
    await user.type(amount, "470000"); // tagihan bulan ini lebih besar dari perkiraan
    await user.click(within(form).getByRole("button", { name: "Bayar & catat" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Bayar tagihan" })).toBeNull());

    const txs = await db.transactions.toArray();
    expect(txs).toHaveLength(1);
    expect(txs[0]).toMatchObject({ type: "expense", amount: 470_000, accountId: "bank", categoryId: "exp-4", description: "Listrik" });
    const next = occurrence(inDays(2), "monthly", 1);
    const r = (await db.recurringRules.get("r1"))!;
    expect(r).toMatchObject({ nextDueDate: next, lastPaidAt: TODAY, amount: 450_000 }); // nominal perkiraan tidak berubah
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Tagihan dibayar\. Jatuh tempo berikutnya/));
    expect(group("Listrik").textContent).toMatch(new RegExp(`Terakhir dibayar`));

    await user.click(screen.getByRole("button", { name: /^Dashboard/ }));
    await waitFor(() => expect(totalBalance(container)).toMatch(/470\.000/));

    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(async () => expect(await db.transactions.count()).toBe(0));
    expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe(inDays(2));
    expect("lastPaidAt" in (await db.recurringRules.get("r1"))!).toBe(false);
    await waitFor(() => expect(totalBalance(container)).toMatch(/Rp\s*0$/));
  });

  it("jatuh tempo kemarin: 'Terlambat', panel Dashboard + lencana; setelah dibayar panel dan lencana hilang", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule({ nextDueDate: inDays(-1), anchorDate: inDays(-1) }));
    await renderApp();
    expect(badge()!.textContent).toBe("1");
    const panel = (await screen.findByText("Tagihan mendatang")).closest(".upcoming") as HTMLElement;
    expect(panel.textContent).toMatch(/Terlambat 1 hari/);
    expect(panel.textContent).toMatch(rp(450_000));

    await user.click(within(panel).getByRole("button", { name: "Bayar Listrik" }));
    const form = await screen.findByRole("form", { name: "Bayar tagihan" });
    await user.click(within(form).getByRole("button", { name: "Bayar & catat" }));
    await waitFor(() => expect(screen.queryByText("Tagihan mendatang")).toBeNull());
    expect(badge()).toBeNull();
    expect(await db.transactions.count()).toBe(1);

    await openBills(user);
    expect(group("Listrik").textContent).toMatch(/Terjadwal/); // jatuh tempo berikutnya ~sebulan lagi
  });

  it("jatuh tempo masih jauh (10 hari): tidak ada panel Dashboard dan tidak ada lencana", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule({ nextDueDate: inDays(10), anchorDate: inDays(10) }));
    await renderApp();
    await waitFor(() => expect(screen.getByText("Saldo rekening")).toBeTruthy());
    expect(screen.queryByText("Tagihan mendatang")).toBeNull();
    expect(badge()).toBeNull();
    await openBills(user);
    expect(group("Listrik").textContent).toMatch(/Terjadwal/);
    expect(group("Listrik").textContent).toMatch(/10 hari lagi/);
  });

  it("rekening default tagihan diarsipkan -> form bayar memakai rekening aktif pertama", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule({ accountId: "cash" }));
    await db.accounts.update("cash", { isActive: false });
    await renderApp();
    await openBills(user);
    const form = await openPayFromBills(user);
    expect((within(form).getByLabelText("Rekening") as HTMLSelectElement).value).toBe("bank");
  });

  it("tagihan dihapus saat form bayar terbuka -> pesan di modal, tidak ada transaksi", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule());
    await renderApp();
    await openBills(user);
    const form = await openPayFromBills(user);
    await db.recurringRules.delete("r1");
    await user.click(within(form).getByRole("button", { name: "Bayar & catat" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/sudah tidak ada/);
    expect(await db.transactions.count()).toBe(0);
  });

  it("batal bayar tidak membocorkan isian ke form 'Catat transaksi'", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule());
    await renderApp();
    await openBills(user);
    const form = await openPayFromBills(user);
    await user.click(within(form).getByRole("button", { name: "Batal" }));
    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const add = await screen.findByRole("form", { name: "Catat transaksi" });
    expect((within(add).getByLabelText("Nominal (Rp)") as HTMLInputElement).value).toBe("");
    expect((within(add).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("");
    expect(within(add).getByRole("button", { name: "Pengeluaran" })).toBeTruthy(); // pilihan jenis kembali
  });
});

describe("lewati, jeda, hapus, edit", () => {
  it("lewati: jadwal maju tanpa transaksi; Urungkan mengembalikan", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule());
    await renderApp();
    await openBills(user);
    await user.click(await screen.findByRole("button", { name: "Lewati Listrik" }));
    await waitFor(async () => expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe(occurrence(inDays(2), "monthly", 1)));
    expect(await db.transactions.count()).toBe(0);
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(async () => expect((await db.recurringRules.get("r1"))!.nextDueDate).toBe(inDays(2)));
  });

  it("jeda: tombol Bayar/Lewati hilang, tidak masuk lencana/panel; aktifkan kembali menggulirkan jatuh tempo lampau", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule({ anchorDate: inDays(-100), nextDueDate: inDays(-100) }));
    await renderApp();
    expect(badge()!.textContent).toBe("1"); // terlambat 100 hari
    await openBills(user);

    await user.click(screen.getByRole("button", { name: "Jeda Listrik" }));
    await waitFor(() => expect(group("Listrik").textContent).toMatch(/Dijeda/));
    expect(screen.queryByRole("button", { name: "Bayar Listrik" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Lewati Listrik" })).toBeNull();
    expect(badge()).toBeNull();

    await user.click(screen.getByRole("button", { name: "Aktifkan Listrik" }));
    await screen.findByRole("button", { name: "Bayar Listrik" });
    const next = (await db.recurringRules.get("r1"))!.nextDueDate;
    expect(next >= TODAY).toBe(true); // tidak kembali sebagai tumpukan "terlambat"
    expect(group("Listrik").textContent).not.toMatch(/Terlambat/);
  });

  it("hapus tagihan: transaksi yang sudah tercatat tetap ada; Urungkan mengembalikan tagihan", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule());
    await db.transactions.add({ id: "t", date: new Date(), type: "expense", amount: 1, accountId: "bank", categoryId: "exp-4", description: "Listrik lama", createdAt: new Date(), updatedAt: new Date() });
    await renderApp();
    await openBills(user);
    await user.click(await screen.findByRole("button", { name: "Hapus tagihan Listrik" }));
    await screen.findByText(/Belum ada tagihan rutin/);
    expect(await db.recurringRules.count()).toBe(0);
    expect(await db.transactions.count()).toBe(1);
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    expect((await screen.findByRole("group", { name: "Tagihan Listrik" })).textContent).toMatch(rp(450_000));
  });

  it("edit: form terisi; ubah nominal saja mempertahankan tanggal awal; ubah tanggal memulai ulang tanggal awal", async () => {
    const user = userEvent.setup();
    await db.recurringRules.add(rule({ anchorDate: inDays(-60), nextDueDate: inDays(3) }));
    await renderApp();
    await openBills(user);

    await user.click(await screen.findByRole("button", { name: "Ubah tagihan Listrik" }));
    let form = await screen.findByRole("form", { name: "Ubah tagihan" });
    expect((within(form).getByLabelText("Nama tagihan") as HTMLInputElement).value).toBe("Listrik");
    expect((within(form).getByLabelText("Jatuh tempo berikutnya") as HTMLInputElement).value).toBe(inDays(3));
    const amount = within(form).getByLabelText("Nominal perkiraan (Rp)") as HTMLInputElement;
    await user.clear(amount);
    await user.type(amount, "500000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(async () => expect((await db.recurringRules.get("r1"))!.amount).toBe(500_000));
    expect((await db.recurringRules.get("r1"))!.anchorDate).toBe(inDays(-60)); // anchor dipertahankan

    await user.click(await screen.findByRole("button", { name: "Ubah tagihan Listrik" }));
    form = await screen.findByRole("form", { name: "Ubah tagihan" });
    fireEvent.change(within(form).getByLabelText("Jatuh tempo berikutnya"), { target: { value: inDays(5) } });
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(async () => expect((await db.recurringRules.get("r1"))!).toMatchObject({ nextDueDate: inDays(5), anchorDate: inDays(5) }));
    expect(await db.recurringRules.count()).toBe(1);
  });
});

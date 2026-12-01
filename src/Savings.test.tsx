import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addDays, addMonths } from "date-fns";
import App from "./App";
import { db, seedDatabase } from "./db";
import { dateInputValue, todayLocal } from "./dateUtils";
import { parseDateKey } from "./recurringRules";

const TODAY = todayLocal();
const rp = (n: number) => new RegExp(`Rp\\s*${n.toLocaleString("id-ID")}`);
type User = ReturnType<typeof userEvent.setup>;

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openSavings(user: User) {
  await user.click(screen.getByRole("button", { name: /^Tabungan/ }));
  await screen.findByRole("heading", { level: 2, name: "Tabungan" });
}
const row = (name: string) => screen.getByRole("group", { name: `Target ${name}` });
const card = (title: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".summary-card")).find(c => c.querySelector(".card-top span")?.textContent === title);
  if (!found) throw new Error(`Kartu "${title}" tidak ditemukan`);
  return found;
};
const totalBalance = (c: HTMLElement) => c.querySelector(".balance-card strong")!.textContent!;

async function addGoal(user: User, name: string, target: string, opts: { account?: string; date?: string } = {}) {
  await user.click(screen.getAllByRole("button", { name: "Tambah target" })[0]);
  const form = await screen.findByRole("form", { name: "Tambah target" });
  await user.type(within(form).getByLabelText("Nama target"), name);
  await user.type(within(form).getByLabelText("Target (Rp)"), target);
  if (opts.account) await user.selectOptions(within(form).getByLabelText("Rekening tabungan"), opts.account);
  if (opts.date) fireEvent.change(within(form).getByLabelText("Tanggal target (opsional)"), { target: { value: opts.date } });
  await user.click(within(form).getByRole("button", { name: "Tambah target" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Tambah target" })).toBeNull());
}
async function deposit(user: User, goalName: string, amount: string) {
  await user.click(screen.getByRole("button", { name: `Setor ke ${goalName}` }));
  const form = await screen.findByRole("form", { name: "Setor ke tabungan" });
  await user.type(within(form).getByLabelText("Nominal (Rp)"), amount);
  await user.click(within(form).getByRole("button", { name: "Setor" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Setor ke tabungan" })).toBeNull());
}

beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); await seedDatabase(); await db.accounts.update("bank", { initialBalance: 5_000_000 }); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("target tabungan", () => {
  it("kosong -> tambah target dengan rekening baru -> rekening + target dibuat; kartu ringkasan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    expect(await screen.findByText(/Belum ada target tabungan/)).toBeTruthy();

    await addGoal(user, "Dana Darurat", "10000000"); // default: rekening baru
    const r = await waitFor(() => row("Dana Darurat"));
    expect(r.textContent).toMatch(/Rp\s*0 dari Rp\s*10\.000\.000 · 0%/);
    expect(r.textContent).toMatch(/Berjalan/);
    expect(r.textContent).toMatch(/Rekening: Dana Darurat/);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/rekening "Dana Darurat" dibuat/));
    expect(card("Total target").textContent).toMatch(rp(10_000_000));
    expect(card("Terkumpul").textContent).toMatch(/Rp\s*0/);

    const goals = await db.savingsGoals.toArray();
    expect(goals).toHaveLength(1);
    expect(await db.accounts.get(goals[0].accountId)).toMatchObject({ name: "Dana Darurat", type: "bank", initialBalance: 0 });
  });

  it("setor: form terkunci ke transfer; progres naik; TOTAL saldo tidak berubah; setoran bukan pengeluaran", async () => {
    const user = userEvent.setup();
    const { container } = await renderApp();
    await waitFor(() => expect(totalBalance(container)).toMatch(/5\.000\.000/));
    await openSavings(user);
    await addGoal(user, "Dana Darurat", "10000000");

    await user.click(await screen.findByRole("button", { name: "Setor ke Dana Darurat" }));
    const form = await screen.findByRole("form", { name: "Setor ke tabungan" });
    expect(within(form).queryByRole("button", { name: "Pengeluaran" })).toBeNull(); // jenis terkunci
    const target = await within(form).findByLabelText("Rekening tujuan") as HTMLSelectElement;
    expect(target.disabled).toBe(true);
    expect(target.selectedOptions[0].textContent).toBe("Dana Darurat");
    const sources = within(within(form).getByLabelText("Rekening asal")).getAllByRole("option").map(o => o.textContent);
    expect(sources).not.toContain("Dana Darurat"); // tidak bisa menyetor dari rekening target sendiri
    expect((within(form).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("Setoran Dana Darurat");

    await user.type(within(form).getByLabelText("Nominal (Rp)"), "2500000");
    await user.click(within(form).getByRole("button", { name: "Setor" }));
    await waitFor(() => expect(row("Dana Darurat").textContent).toMatch(/Rp\s*2\.500\.000 dari Rp\s*10\.000\.000 · 25%/));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Setoran Rp\s*2\.500\.000 ke "Dana Darurat" dicatat/));
    expect(row("Dana Darurat").textContent).toMatch(/Sisa Rp\s*7\.500\.000/);

    const tx = (await db.transactions.toArray())[0];
    expect(tx).toMatchObject({ type: "transfer", amount: 2_500_000, accountId: "bank", description: "Setoran Dana Darurat" });
    expect(tx.toAccountId).toBe((await db.savingsGoals.toArray())[0].accountId);
    expect("categoryId" in tx).toBe(false);

    await user.click(screen.getByRole("button", { name: /^Dashboard/ }));
    await waitFor(() => expect(totalBalance(container)).toMatch(/5\.000\.000/)); // total tetap (transfer)
  });

  it("setoran sampai target -> 'Tercapai'; menghapus setoran (ke Sampah) menurunkan progres", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Liburan", "1000000");
    await deposit(user, "Liburan", "1000000");
    await waitFor(() => expect(row("Liburan").textContent).toMatch(/Tercapai/));
    expect(row("Liburan").textContent).toMatch(/Target tercapai/);
    expect(within(row("Liburan")).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");

    await user.click(screen.getByRole("button", { name: /^Transaksi/ }));
    await user.click(await screen.findByRole("button", { name: "Hapus transaksi: Setoran Liburan" }));
    await openSavings(user);
    await waitFor(() => expect(row("Liburan").textContent).toMatch(/Rp\s*0 dari/));
    expect(row("Liburan").textContent).not.toMatch(/Tercapai/);
  });

  it("tanggal target 3 bulan lagi -> perkiraan setoran per bulan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Motor", "10000000", { date: dateInputValue(addMonths(parseDateKey(TODAY), 3)) });
    const r = await waitFor(() => row("Motor"));
    expect(r.textContent).toMatch(/Perlu sekitar Rp\s*3\.333\.334 per bulan \(3 bulan lagi\)/);
    expect(r.textContent).toMatch(/Target /);
  });

  it("validasi di modal: tanggal lampau, nama kembar, nominal 0; rekening yang sudah dipakai tidak muncul sebagai pilihan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Dana Darurat", "10000000", { account: "Tunai" });
    await screen.findByRole("group", { name: "Target Dana Darurat" });

    await user.click(screen.getAllByRole("button", { name: "Tambah target" })[0]);
    const form = await screen.findByRole("form", { name: "Tambah target" });
    const options = within(within(form).getByLabelText("Rekening tabungan")).getAllByRole("option").map(o => o.textContent);
    expect(options).toEqual(["+ Buat rekening baru untuk target ini", "Rekening Bank"]); // Tunai sudah dipakai

    await user.type(within(form).getByLabelText("Nama target"), "dana darurat");
    await user.type(within(form).getByLabelText("Target (Rp)"), "1000");
    fireEvent.submit(form);
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Sudah ada target aktif bernama/);

    await user.clear(within(form).getByLabelText("Nama target"));
    await user.type(within(form).getByLabelText("Nama target"), "Baru");
    fireEvent.change(within(form).getByLabelText("Tanggal target (opsional)"), { target: { value: dateInputValue(addDays(parseDateKey(TODAY), -1)) } });
    fireEvent.submit(form);
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toMatch(/Tanggal target sudah lewat/));

    fireEvent.change(within(form).getByLabelText("Tanggal target (opsional)"), { target: { value: "" } });
    fireEvent.change(within(form).getByLabelText("Target (Rp)"), { target: { value: "0" } });
    fireEvent.submit(form);
    await waitFor(() => expect(within(form).getByRole("alert").textContent).toMatch(/Target harus bilangan bulat/));
    expect(await db.savingsGoals.count()).toBe(1);
  });

  it("nama target sama dengan nama rekening yang sudah ada (pilihan 'rekening baru') -> pesan jelas, tidak ada yang dibuat", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await user.click(screen.getAllByRole("button", { name: "Tambah target" })[0]);
    const form = await screen.findByRole("form", { name: "Tambah target" });
    await user.type(within(form).getByLabelText("Nama target"), "Tunai"); // sudah ada rekening bernama Tunai
    await user.type(within(form).getByLabelText("Target (Rp)"), "1000000");
    await user.click(within(form).getByRole("button", { name: "Tambah target" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Sudah ada rekening bernama "Tunai"\. Pilih rekening yang sudah ada/);
    expect(await db.savingsGoals.count()).toBe(0);
    expect(await db.accounts.count()).toBe(2);
  });

  it("ubah target: form terisi; nama/target berubah; rekening tetap", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Motor", "10000000", { account: "Tunai" });
    await user.click(await screen.findByRole("button", { name: "Ubah target Motor" }));
    const form = await screen.findByRole("form", { name: "Ubah target" });
    expect((within(form).getByLabelText("Rekening tabungan") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Tunai");
    const amount = within(form).getByLabelText("Target (Rp)") as HTMLInputElement;
    expect(amount.value).toBe("10000000");
    await user.clear(amount);
    await user.type(amount, "12000000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(row("Motor").textContent).toMatch(/Rp\s*12\.000\.000/));
    expect((await db.savingsGoals.toArray())[0]).toMatchObject({ targetAmount: 12_000_000, accountId: "cash" });
  });

  it("rekening yang dipakai target aktif tidak bisa diarsipkan; setelah target selesai bisa", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Motor", "10000000", { account: "Tunai" });
    await screen.findByRole("group", { name: "Target Motor" });

    await user.click(screen.getByRole("button", { name: /^Rekening/ }));
    const tunai = (await screen.findByRole("heading", { name: "Tunai" })).closest(".account-card") as HTMLElement;
    await user.click(within(tunai).getByRole("button", { name: /Arsipkan/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/dipakai target tabungan "Motor"/));
    expect((await db.accounts.get("cash"))!.isActive).toBe(true);

    await user.click(screen.getByRole("button", { name: /^Tabungan/ }));
    await user.click(await screen.findByRole("button", { name: "Selesaikan Motor" }));
    await screen.findByText(/Target selesai \(1\)/);
    await user.click(screen.getByRole("button", { name: /^Rekening/ }));
    const tunai2 = (await screen.findByRole("heading", { name: "Tunai" })).closest(".account-card") as HTMLElement;
    await user.click(within(tunai2).getByRole("button", { name: /Arsipkan/ }));
    await waitFor(async () => expect((await db.accounts.get("cash"))!.isActive).toBe(false));
  });

  it("selesai -> Urungkan; buka kembali ditolak kalau rekeningnya sudah dipakai target aktif lain", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "A", "1000000", { account: "Tunai" });
    await user.click(await screen.findByRole("button", { name: "Selesaikan A" }));
    await screen.findByText(/Target selesai \(1\)/);
    await user.click(screen.getByRole("button", { name: "Urungkan" })); // buka kembali lewat toast
    await screen.findByRole("group", { name: "Target A" });
    expect((await db.savingsGoals.toArray())[0].status).toBe("active");

    await user.click(screen.getByRole("button", { name: "Selesaikan A" }));
    await screen.findByText(/Target selesai \(1\)/);
    await addGoal(user, "B", "2000000", { account: "Tunai" }); // rekening Tunai sudah bebas
    await user.click(await screen.findByRole("button", { name: "Buka kembali A" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/sudah dipakai target aktif lain/));
    expect((await db.savingsGoals.toArray()).find(g => g.name === "A")!.status).toBe("done");
  });

  it("hapus target: rekening dan setoran tetap ada; Urungkan mengembalikan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Liburan", "1000000");
    await deposit(user, "Liburan", "300000");
    await user.click(await screen.findByRole("button", { name: "Hapus target Liburan" }));
    await screen.findByText(/Belum ada target tabungan/);
    expect(await db.savingsGoals.count()).toBe(0);
    expect(await db.accounts.count()).toBe(3);
    expect(await db.transactions.count()).toBe(1);
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(row("Liburan").textContent).toMatch(/Rp\s*300\.000 dari/));
  });

  it("setor tanpa rekening sumber lain -> pesan jelas; batal setor tidak membocorkan mode ke 'Catat transaksi'", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openSavings(user);
    await addGoal(user, "Liburan", "1000000", { account: "Tunai" });
    await db.accounts.update("bank", { isActive: false }); // dari "tab lain": satu-satunya rekening aktif = rekening target
    document.dispatchEvent(new Event("visibilitychange"));  // tab ini kembali terlihat -> data dimuat ulang
    await waitFor(() => expect(row("Liburan")).toBeTruthy());
    await new Promise(r => setTimeout(r, 50));
    await user.click(await screen.findByRole("button", { name: "Setor ke Liburan" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Belum ada rekening sumber dana/));
    expect(screen.queryByRole("form", { name: "Setor ke tabungan" })).toBeNull();

    await db.accounts.update("bank", { isActive: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(r => setTimeout(r, 50));
    await user.click(await screen.findByRole("button", { name: "Setor ke Liburan" }));
    const form = await screen.findByRole("form", { name: "Setor ke tabungan" });
    await user.click(within(form).getByRole("button", { name: "Batal" }));
    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const add = await screen.findByRole("form", { name: "Catat transaksi" });
    expect(within(add).getByRole("button", { name: "Pengeluaran" })).toBeTruthy();
    expect((within(add).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("");
  });
});

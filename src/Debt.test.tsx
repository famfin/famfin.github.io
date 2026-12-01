import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addDays } from "date-fns";
import App from "./App";
import { db, seedDatabase } from "./db";
import { dateInputValue, todayLocal } from "./dateUtils";
import { parseDateKey } from "./recurringRules";

const TODAY = todayLocal();
const inDays = (n: number) => dateInputValue(addDays(parseDateKey(TODAY), n));
type User = ReturnType<typeof userEvent.setup>;

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openDebts(user: User) {
  await user.click(screen.getByRole("button", { name: /^Hutang/ }));
  await screen.findByRole("heading", { level: 2, name: "Hutang & piutang" });
}
const card = (title: string) => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(".summary-card")).find(c => c.querySelector(".card-top span")?.textContent === title);
  if (!found) throw new Error(`Kartu "${title}" tidak ditemukan`);
  return found;
};
const cardValue = (title: string) => card(title).querySelector("strong")!.textContent!;

async function addDebt(user: User, o: { person: string; amount: string; lent?: boolean; due?: string }) {
  await user.click(screen.getAllByRole("button", { name: "Catat hutang" })[0]);
  const form = await screen.findByRole("form", { name: "Catat hutang" });
  if (o.lent) await user.click(within(form).getByRole("button", { name: "Piutang saya" }));
  await user.type(within(form).getByLabelText(o.lent ? "Siapa yang berhutang" : "Berhutang ke siapa"), o.person);
  await user.type(within(form).getByLabelText("Nominal (Rp)"), o.amount);
  if (o.due) fireEvent.change(within(form).getByLabelText("Jatuh tempo (opsional)"), { target: { value: o.due } });
  await user.click(within(form).getByRole("button", { name: "Simpan catatan" }));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Catat hutang" })).toBeNull());
}
async function payIn(user: User, group: string, amount: string) {
  await user.click(within(screen.getByRole("group", { name: group })).getByRole("button", { name: `Catat pembayaran ${group}` }));
  const form = await screen.findByRole("form", { name: "Catat pembayaran" });
  await user.type(within(form).getByLabelText("Nominal (Rp)"), amount);
  await user.click(within(form).getByRole("button", { name: "Simpan pembayaran" }));
  return form;
}

beforeEach(async () => { await db.delete(); await db.open(); localStorage.clear(); await seedDatabase(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("halaman Hutang & piutang", () => {
  it("kosong -> tambah hutang -> baris & kartu; bayar sebagian -> sisa; bayar sisanya -> lunas; saldo rekening tidak berubah", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openDebts(user);
    expect(await screen.findByText(/Belum ada catatan/)).toBeTruthy();

    await addDebt(user, { person: "Budi", amount: "2000000" });
    const g = "Hutang ke Budi";
    const row = await waitFor(() => screen.getByRole("group", { name: g }));
    expect(within(row).getByText("Berjalan")).toBeTruthy();
    expect(cardValue("Sisa hutang saya")).toMatch(/2\.000\.000/);

    await payIn(user, g, "500000");
    await waitFor(() => expect(screen.queryByRole("form", { name: "Catat pembayaran" })).toBeNull());
    await waitFor(() => expect(within(screen.getByRole("group", { name: g })).getByText(/Sisa Rp\s*1\.500\.000/)).toBeTruthy());
    expect(cardValue("Sisa hutang saya")).toMatch(/1\.500\.000/);
    expect(within(screen.getByRole("group", { name: g })).getByText("Riwayat pembayaran (1)")).toBeTruthy();

    await payIn(user, g, "1500000");
    await waitFor(() => expect(within(screen.getByRole("group", { name: g })).getByText("Lunas", { selector: ".status-pill" })).toBeTruthy());
    expect(within(screen.getByRole("group", { name: g })).queryByRole("button", { name: `Catat pembayaran ${g}` })).toBeNull();
    expect(cardValue("Sisa hutang saya")).toMatch(/Rp\s*0/);
    expect(await db.transactions.count()).toBe(0); // buku terpisah
  });

  it("piutang: tombol Terima, kartu piutang terpisah; pembayaran melebihi sisa ditolak dengan pesan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openDebts(user);
    await addDebt(user, { person: "Sari", amount: "300000", lent: true });
    const g = "Piutang dari Sari";
    const row = await waitFor(() => screen.getByRole("group", { name: g }));
    expect(within(row).getByRole("button", { name: `Catat pembayaran ${g}` }).textContent).toBe("Terima");
    expect(cardValue("Sisa piutang saya")).toMatch(/300\.000/);
    expect(cardValue("Sisa hutang saya")).toMatch(/Rp\s*0/);

    const form = await payIn(user, g, "400000");
    expect((await within(form).findByRole("alert")).textContent).toMatch(/melebihi sisa/);
    expect(await db.debtPayments.count()).toBe(0);
  });

  it("validasi form: nama kosong dan nominal salah menampilkan pesan, tidak menyimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openDebts(user);
    await user.click(screen.getAllByRole("button", { name: "Catat hutang" })[0]);
    const form = await screen.findByRole("form", { name: "Catat hutang" });
    await user.click(within(form).getByRole("button", { name: "Simpan catatan" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Nama/);
    await user.type(within(form).getByLabelText("Berhutang ke siapa"), "Budi");
    await user.click(within(form).getByRole("button", { name: "Simpan catatan" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Nominal/);
    expect(await db.debts.count()).toBe(0);
  });

  it("terlambat/segera: pill, kartu Perlu perhatian, dan lencana di menu", async () => {
    await db.debts.bulkAdd([
      { id: "a", direction: "owe", person: "Telat", principal: 100_000, startDate: inDays(-30), dueDate: inDays(-3), note: "", createdAt: new Date() },
      { id: "b", direction: "lent", person: "Dekat", principal: 200_000, startDate: inDays(-30), dueDate: inDays(2), note: "", createdAt: new Date() },
      { id: "c", direction: "owe", person: "Jauh", principal: 300_000, startDate: inDays(-30), dueDate: inDays(90), note: "", createdAt: new Date() }
    ]);
    const user = userEvent.setup();
    await renderApp();
    expect(screen.getByLabelText("2 hutang atau piutang perlu perhatian")).toBeTruthy();
    await openDebts(user);
    expect(within(screen.getByRole("group", { name: "Hutang ke Telat" })).getByText("Terlambat")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Piutang dari Dekat" })).getByText("Segera")).toBeTruthy();
    expect(within(screen.getByRole("group", { name: "Hutang ke Jauh" })).getByText("Berjalan")).toBeTruthy();
    expect(cardValue("Perlu perhatian")).toBe("2");
  });

  it("ubah: jenis terkunci; nominal di bawah yang sudah dibayar ditolak; dueDate bisa dikosongkan", async () => {
    await db.debts.add({ id: "d", direction: "owe", person: "Budi", principal: 1_000_000, startDate: inDays(-10), dueDate: inDays(30), note: "", createdAt: new Date() });
    await db.debtPayments.add({ id: "p", debtId: "d", date: inDays(-5), amount: 400_000, note: "", createdAt: new Date() });
    const user = userEvent.setup();
    await renderApp();
    await openDebts(user);
    await user.click(screen.getByRole("button", { name: "Ubah Hutang ke Budi" }));
    const form = await screen.findByRole("form", { name: "Ubah hutang" });
    expect((within(form).getByRole("button", { name: "Piutang saya" }) as HTMLButtonElement).disabled).toBe(true);

    const amount = within(form).getByLabelText("Nominal (Rp)");
    await user.clear(amount); await user.type(amount, "300000");
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/sudah dibayar/);
    expect((await db.debts.get("d"))!.principal).toBe(1_000_000);

    await user.clear(amount); await user.type(amount, "900000");
    fireEvent.change(within(form).getByLabelText("Jatuh tempo (opsional)"), { target: { value: "" } });
    await user.click(within(form).getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Ubah hutang" })).toBeNull());
    const saved = (await db.debts.get("d"))!;
    expect(saved.principal).toBe(900_000);
    expect(saved.dueDate).toBeUndefined();
  });

  it("Urungkan pembayaran; hapus pembayaran + Urungkan; hapus catatan memakai riwayatnya + Urungkan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openDebts(user);
    await addDebt(user, { person: "Budi", amount: "1000000" });
    const g = "Hutang ke Budi";
    await payIn(user, g, "250000");
    await waitFor(() => expect(db.debtPayments.count()).resolves.toBe(1));

    await user.click(await screen.findByRole("button", { name: "Urungkan" })); // urungkan pembayaran
    await waitFor(() => expect(db.debtPayments.count()).resolves.toBe(0));

    await payIn(user, g, "250000");
    await waitFor(() => expect(db.debtPayments.count()).resolves.toBe(1));
    await user.click(await screen.findByText("Riwayat pembayaran (1)"));
    await user.click(screen.getByRole("button", { name: new RegExp(`^Hapus pembayaran .* dari ${g}$`) }));
    await waitFor(() => expect(db.debtPayments.count()).resolves.toBe(0));
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(db.debtPayments.count()).resolves.toBe(1));

    await user.click(screen.getByRole("button", { name: `Hapus ${g}` }));
    await waitFor(() => expect(db.debts.count()).resolves.toBe(0));
    expect(await db.debtPayments.count()).toBe(0);
    await user.click(await screen.findByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(db.debts.count()).resolves.toBe(1));
    expect(await db.debtPayments.count()).toBe(1);
  });
});

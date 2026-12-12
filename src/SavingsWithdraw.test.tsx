import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, calculateBalances } from "./db";
import { setPeriodStartDay } from "./dateUtils";

type User = ReturnType<typeof userEvent.setup>;

async function seedGoal(opts: { saved: number; goalName?: string; status?: "active" | "done" } = { saved: 2_000_000 }) {
  const name = opts.goalName ?? "Dana Darurat";
  await db.accounts.add({ id: "sv", name, type: "bank", initialBalance: opts.saved, isActive: true, createdAt: new Date() });
  await db.savingsGoals.add({ id: "g1", name, targetAmount: 10_000_000, accountId: "sv", status: opts.status ?? "active", createdAt: new Date() });
  return name;
}
async function openSavings(user: User) {
  render(<App />);
  await screen.findByRole("heading", { level: 2, name: "Ringkasan keuangan" }); // bukan nama rekening: ada tes yang menonaktifkan semuanya
  await user.click(screen.getByRole("button", { name: /^Tabungan/ }));
  await screen.findByRole("heading", { level: 2, name: "Tabungan" });
}
const withdrawForm = () => screen.findByRole("form", { name: "Tarik dari tabungan" });
const total = async () => calculateBalances(await db.accounts.toArray(), (await db.transactions.toArray()).filter(t => !t.deletedAt)).filter(a => a.isActive).reduce((s, a) => s + a.balance, 0);

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  await db.accounts.update("bank", { initialBalance: 5_000_000 });
});
afterEach(() => { vi.restoreAllMocks(); });

describe("Tarik dari tabungan", () => {
  it("form: rekening asal terkunci ke rekening target, tujuan bisa dipilih (tanpa rekening target), judul dan tombol 'Tarik'", async () => {
    const user = userEvent.setup();
    const name = await seedGoal();
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    const form = await withdrawForm();
    expect(within(form).getByRole("heading", { level: 2, name: "Tarik dari tabungan" })).toBeTruthy();
    expect(within(form).getByText(/transfer dari rekening target/)).toBeTruthy();
    const from = within(form).getByLabelText("Rekening asal") as HTMLSelectElement;
    expect(from.disabled).toBe(true);
    expect(from.value).toBe("sv");
    expect(within(from).getAllByRole("option").map(o => o.textContent)).toEqual([name]);
    const to = within(form).getByLabelText("Rekening tujuan") as HTMLSelectElement;
    expect(to.disabled).toBe(false);
    expect(Array.from(to.options).map(o => o.value)).not.toContain("sv");
    expect((within(form).getByLabelText("Nominal (Rp)") as HTMLInputElement).value).toBe("");
    expect(within(form).getByRole("button", { name: "Tarik" })).toBeTruthy();
  });

  it("penarikan dicatat sebagai transfer: saldo target turun, tujuan naik, total saldo tidak berubah", async () => {
    const user = userEvent.setup();
    const name = await seedGoal({ saved: 2_000_000 });
    const before = await total();
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    const form = await withdrawForm();
    await user.selectOptions(within(form).getByLabelText("Rekening tujuan"), "bank");
    await user.type(within(form).getByLabelText("Nominal (Rp)"), "500000");
    await user.click(within(form).getByRole("button", { name: "Tarik" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Tarik dari tabungan" })).toBeNull());

    const [tx] = await db.transactions.toArray();
    expect(tx).toMatchObject({ type: "transfer", amount: 500_000, accountId: "sv", toAccountId: "bank", description: `Penarikan ${name}` });
    expect(tx.categoryId).toBeUndefined();
    const balances = new Map(calculateBalances(await db.accounts.toArray(), [tx]).map(a => [a.id, a.balance]));
    expect(balances.get("sv")).toBe(1_500_000);
    expect(balances.get("bank")).toBe(5_500_000);
    expect(await total()).toBe(before);
    expect(screen.getByRole("status").textContent).toMatch(/Penarikan Rp\s*500\.000 dari "Dana Darurat" dicatat/);
    // progres kartu ikut turun
    expect(within(screen.getByRole("group", { name: `Target ${name}` })).getByText(/15%/)).toBeTruthy();
  });

  it("menarik semua saldo (tepat sama) boleh", async () => {
    const user = userEvent.setup();
    const name = await seedGoal({ saved: 750_000 });
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    const form = await withdrawForm();
    await user.type(within(form).getByLabelText("Nominal (Rp)"), "750000");
    await user.click(within(form).getByRole("button", { name: "Tarik" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Tarik dari tabungan" })).toBeNull());
    expect(await db.transactions.count()).toBe(1);
  });

  it("nominal melebihi saldo tabungan ditolak dengan pesan jelas; form tetap terbuka dan tidak ada transaksi", async () => {
    const user = userEvent.setup();
    const name = await seedGoal({ saved: 300_000 });
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    const form = await withdrawForm();
    await user.type(within(form).getByLabelText("Nominal (Rp)"), "300001");
    await user.click(within(form).getByRole("button", { name: "Tarik" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/melebihi saldo tabungan \(Rp\s*300\.000\)/);
    expect(await db.transactions.count()).toBe(0);
    expect(screen.getByRole("form", { name: "Tarik dari tabungan" })).toBeTruthy();
  });

  it("saldo nol: tombol Tarik dinonaktifkan", async () => {
    const user = userEvent.setup();
    const name = await seedGoal({ saved: 0 });
    await openSavings(user);
    expect((screen.getByRole("button", { name: `Tarik dari ${name}` }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("tidak ada rekening tujuan selain rekening target: pesan, form tidak dibuka", async () => {
    const user = userEvent.setup();
    const name = await seedGoal();
    for (const id of ["cash", "bank", "ewallet"]) await db.accounts.update(id, { isActive: false });
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    expect(screen.getByRole("status").textContent).toMatch(/Belum ada rekening tujuan/);
    expect(screen.queryByRole("form", { name: "Tarik dari tabungan" })).toBeNull();
  });

  it("target yang sudah selesai tidak punya tombol Tarik", async () => {
    const user = userEvent.setup();
    const name = await seedGoal({ saved: 1_000_000, status: "done" });
    await openSavings(user);
    expect(screen.queryByRole("button", { name: `Tarik dari ${name}` })).toBeNull();
  });

  it("Setor tidak berubah: asal dipilih, tujuan terkunci ke rekening target", async () => {
    const user = userEvent.setup();
    const name = await seedGoal();
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Setor ke ${name}` }));
    const form = await screen.findByRole("form", { name: "Setor ke tabungan" });
    expect((within(form).getByLabelText("Rekening asal") as HTMLSelectElement).disabled).toBe(false);
    expect((within(form).getByLabelText("Rekening tujuan") as HTMLSelectElement).disabled).toBe(true);
    expect(within(form).getByRole("button", { name: "Setor" })).toBeTruthy();
  });

  it("setelah Tarik lalu membuka Setor, form tidak membawa mode tarik (asal tidak terkunci)", async () => {
    const user = userEvent.setup();
    const name = await seedGoal();
    await openSavings(user);
    await user.click(screen.getByRole("button", { name: `Tarik dari ${name}` }));
    await withdrawForm();
    await user.click(screen.getByRole("button", { name: "Tutup" }));
    await user.click(screen.getByRole("button", { name: `Setor ke ${name}` }));
    const form = await screen.findByRole("form", { name: "Setor ke tabungan" });
    expect((within(form).getByLabelText("Rekening asal") as HTMLSelectElement).disabled).toBe(false);
  });
});

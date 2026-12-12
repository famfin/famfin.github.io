import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type RecurringRule } from "./db";
import { payBill } from "./recurringActions";
import { formatDateKey } from "./RecurringPage";
import { setPeriodStartDay } from "./dateUtils";

const rule = (): RecurringRule => ({
  id: "r1", name: "Listrik", type: "expense", amount: 100_000, accountId: "cash", categoryId: "exp-1",
  frequency: "monthly", anchorDate: "2026-11-05", nextDueDate: "2026-11-05", isActive: true, createdAt: new Date(), updatedAt: new Date()
} as RecurringRule);
const parsed = (month: number) => ({ type: "expense" as const, date: new Date(2026, month, 5, 12), amount: 100_000, accountId: "cash", categoryId: "exp-1", description: "Listrik" });
const getRule = () => db.recurringRules.get("r1") as Promise<RecurringRule>;
const DUE = formatDateKey("2026-11-05");

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  await db.recurringRules.add(rule());
});
afterEach(() => { vi.restoreAllMocks(); });

async function openTransactions(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await screen.findByText("Rekening Bank");
  await user.click(screen.getByRole("button", { name: "Transaksi" }));
  await screen.findByLabelText("Cari transaksi");
}
const deleteBtn = () => screen.getByRole("button", { name: "Hapus transaksi: Listrik" });
const dialog = () => screen.queryByRole("dialog", { name: "Hapus pembayaran tagihan?" });

describe("hapus pembayaran tagihan", () => {
  it("transaksi pembayaran diberi penanda 'Tagihan'; transaksi biasa tidak", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    await db.transactions.add({ id: "plain", date: new Date(2026, 10, 6, 12), type: "expense", amount: 5_000, accountId: "cash", categoryId: "exp-1", description: "Parkir", createdAt: new Date(), updatedAt: new Date() });
    await openTransactions(user);
    const rows = document.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);
    const tagged = [...rows].filter(r => r.querySelector(".tx-tag"));
    expect(tagged).toHaveLength(1);
    expect(tagged[0].textContent).toContain("Listrik");
  });

  it("dialog muncul dulu (belum ada yang dihapus); 'Hapus & mundurkan' menghapus dan memundurkan jadwal; 'Urungkan' memajukan lagi", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
    await openTransactions(user);

    await user.click(deleteBtn());
    expect(dialog()).toBeTruthy();
    expect(within(dialog()!).getByText(new RegExp(`jatuh tempo ${DUE}`))).toBeTruthy();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1); // belum terhapus
    expect((await getRule()).nextDueDate).toBe("2026-12-05");

    await user.click(within(dialog()!).getByRole("button", { name: /Hapus & mundurkan jadwal/ }));
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(0));
    expect(dialog()).toBeNull();
    expect((await getRule()).nextDueDate).toBe("2026-11-05");
    expect(screen.getByRole("status").textContent).toMatch(/Jadwal tagihan dimundurkan ke/);

    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(1));
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
    expect(screen.getByRole("status").textContent).toMatch(/dimajukan lagi ke/);
  });

  it("'Hapus saja': transaksi ke sampah, jadwal tetap; Urungkan tidak mengubah jadwal", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    await openTransactions(user);
    await user.click(deleteBtn());
    await user.click(within(dialog()!).getByRole("button", { name: "Hapus saja (jadwal tetap)" }));
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(0));
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
    const note = screen.getByRole("status").textContent!;
    expect(note).toMatch(/^Transaksi dipindahkan ke sampah\./);
    expect(note).not.toMatch(/dimundurkan/); // jadwal memang tidak disentuh
    await user.click(screen.getByRole("button", { name: "Urungkan" }));
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(1));
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
  });

  it("'Batal' dan klik latar menutup dialog tanpa mengubah apa pun", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    await openTransactions(user);
    await user.click(deleteBtn());
    await user.click(within(dialog()!).getByRole("button", { name: "Batal" }));
    expect(dialog()).toBeNull();
    await user.click(deleteBtn());
    await user.pointer({ target: document.querySelector(".modal-backdrop")!, keys: "[MouseLeft]" });
    expect(dialog()).toBeNull();
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
  });

  it("pembayaran lama (jadwal sudah maju lagi): langsung ke sampah tanpa dialog", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    await payBill("r1", { ...parsed(11), description: "Listrik" }, new Date());
    await openTransactions(user);
    expect(document.querySelectorAll("tbody tr")).toHaveLength(2);
    // baris pertama = terbaru; pembayaran lama ada di baris kedua
    const oldRow = document.querySelectorAll("tbody tr")[1];
    await user.click(within(oldRow as HTMLElement).getByRole("button", { name: "Hapus transaksi: Listrik" }));
    expect(dialog()).toBeNull();
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(1));
    expect((await getRule()).nextDueDate).toBe("2027-01-05");
  });

  it("transaksi biasa: langsung ke sampah tanpa dialog", async () => {
    const user = userEvent.setup();
    await db.transactions.add({ id: "plain", date: new Date(), type: "expense", amount: 5_000, accountId: "cash", categoryId: "exp-1", description: "Listrik", createdAt: new Date(), updatedAt: new Date() });
    await openTransactions(user);
    await user.click(deleteBtn());
    expect(dialog()).toBeNull();
    await waitFor(() => expect(document.querySelectorAll("tbody tr")).toHaveLength(0));
  });

  it("mengedit transaksi pembayaran TIDAK memutus tautan: setelah edit, hapus tetap menawarkan mundurkan jadwal", async () => {
    const user = userEvent.setup();
    const { txId } = await payBill("r1", parsed(10), new Date());
    await openTransactions(user);
    await user.click(screen.getByRole("button", { name: "Edit transaksi: Listrik" }));
    const amount = await screen.findByLabelText("Nominal (Rp)");
    await user.clear(amount);
    await user.type(amount, "120000");
    await user.click(screen.getByRole("button", { name: "Simpan perubahan" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Transaksi diperbarui/));

    const tx = (await db.transactions.get(txId))!;
    expect(tx.amount).toBe(120_000);
    expect([tx.recurringId, tx.recurringDue]).toEqual(["r1", "2026-11-05"]);
    await user.click(deleteBtn());
    expect(dialog()).toBeTruthy();
  });

  it("pulihkan dari Sampah memajukan jadwal lagi kalau tadi dimundurkan", async () => {
    const user = userEvent.setup();
    await payBill("r1", parsed(10), new Date());
    await openTransactions(user);
    await user.click(deleteBtn());
    await user.click(within(dialog()!).getByRole("button", { name: /Hapus & mundurkan jadwal/ }));
    await waitFor(() => expect((screen.getByRole("status")).textContent).toMatch(/dimundurkan/));
    expect((await getRule()).nextDueDate).toBe("2026-11-05");

    await user.click(screen.getByRole("button", { name: /Sampah \(1\)/ }));
    await user.click(await screen.findByRole("button", { name: "Pulihkan transaksi: Listrik" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/dimajukan lagi ke/));
    expect((await getRule()).nextDueDate).toBe("2026-12-05");
  });
});

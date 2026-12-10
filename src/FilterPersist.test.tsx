import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase, type Transaction } from "./db";
import { setPeriodStartDay } from "./dateUtils";

const NOW = new Date();
const tx = (id: string, description: string, over: Partial<Transaction> = {}): Transaction => ({
  id, date: NOW, type: "expense", amount: 20_000, accountId: "cash", categoryId: "exp-1", description, createdAt: NOW, updatedAt: NOW, ...over
});
const rowCount = () => document.querySelectorAll("tbody tr").length;

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  await db.transactions.bulkAdd([tx("a", "Nasi goreng"), tx("b", "Bensin motor"), tx("c", "Kopi susu", { deletedAt: NOW })]);
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { vi.restoreAllMocks(); });

async function openTransactions(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await screen.findByText("Rekening Bank");
  await user.click(screen.getByRole("button", { name: "Transaksi" }));
  await screen.findByLabelText("Cari transaksi");
}

describe("filter transaksi bertahan di sesi", () => {
  it("pencarian tetap ada setelah pindah halaman dan kembali", async () => {
    const user = userEvent.setup();
    await openTransactions(user);
    expect(rowCount()).toBe(2);
    await user.type(screen.getByLabelText("Cari transaksi"), "bensin");
    expect(rowCount()).toBe(1);

    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Transaksi" }));
    expect((screen.getByLabelText("Cari transaksi") as HTMLInputElement).value).toBe("bensin");
    expect(rowCount()).toBe(1);
    expect(screen.getByText(/Menampilkan 1 dari 2 transaksi/)).toBeTruthy();
  });

  it("filter lanjutan juga bertahan, panelnya terbuka, dan Reset membersihkan semuanya", async () => {
    const user = userEvent.setup();
    await openTransactions(user);
    await user.click(screen.getByRole("button", { name: /^Filter/ }));
    await user.selectOptions(screen.getByLabelText("Filter jenis"), "income");
    expect(rowCount()).toBe(0);

    await user.click(screen.getByRole("button", { name: "Dashboard" }));
    await user.click(screen.getByRole("button", { name: "Transaksi" }));
    expect((screen.getByLabelText("Filter jenis") as HTMLSelectElement).value).toBe("income");
    expect(rowCount()).toBe(0);

    await user.click(screen.getByRole("button", { name: /Reset/ }));
    expect(rowCount()).toBe(2);
  });

  it("filter yang sama dipakai di Sampah", async () => {
    const user = userEvent.setup();
    await openTransactions(user);
    await user.type(screen.getByLabelText("Cari transaksi"), "kopi");
    expect(rowCount()).toBe(0); // "Kopi susu" ada di sampah, bukan di daftar aktif
    await user.click(screen.getByRole("button", { name: /Sampah \(1\)/ }));
    await waitFor(() => expect(rowCount()).toBe(1));
    expect(screen.getByText(/Menampilkan 1 dari 1 transaksi di sampah/)).toBeTruthy();
    await user.clear(screen.getByLabelText("Cari transaksi"));
    await user.type(screen.getByLabelText("Cari transaksi"), "bensin");
    expect(screen.getByText("Tidak ada transaksi di sampah yang cocok dengan filter.")).toBeTruthy();
  });
});

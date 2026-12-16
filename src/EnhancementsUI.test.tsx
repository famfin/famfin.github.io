import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase } from "./db";
import { todayLocal } from "./dateUtils";

const NOW = new Date();
const TODAY = todayLocal();

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}

beforeEach(async () => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  await db.delete();
  await db.open();
  await seedDatabase();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-theme");
});

describe("peningkatan UX & fitur baru di UI", () => {
  it("AmountField menampilkan pratinjau format rupiah & tombol cepat (+10rb, +50rb)", async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getAllByRole("button", { name: /Catat transaksi/ })[0]);
    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    await user.click(within(form).getByRole("button", { name: "+50rb" }));
    await user.click(within(form).getByRole("button", { name: "+10rb" }));
    expect((within(form).getByLabelText("Nominal (Rp)") as HTMLInputElement).value).toBe("60000");
    expect(within(form).getByText(/= Rp\s*60\.000/)).toBeTruthy();
  });

  it("Duplikat transaksi membuka form terisi tanggal hari ini tanpa mengubah transaksi asal", async () => {
    const user = userEvent.setup();
    await db.transactions.add({
      id: "orig", date: new Date(2026, 0, 5, 12), type: "expense", amount: 45_000,
      accountId: "cash", categoryId: "exp-1", description: "Bakso langganan", createdAt: NOW, updatedAt: NOW
    });
    await renderApp();
    await user.click(screen.getByRole("button", { name: "Transaksi" }));
    await user.click(await screen.findByRole("button", { name: "Duplikat transaksi: Bakso langganan" }));

    const form = await screen.findByRole("form", { name: "Catat transaksi" });
    expect((within(form).getByLabelText("Nominal (Rp)") as HTMLInputElement).value).toBe("45000");
    expect((within(form).getByLabelText("Keterangan") as HTMLInputElement).value).toBe("Bakso langganan");
    expect((within(form).getByLabelText("Tanggal") as HTMLInputElement).value).toBe(TODAY);
    await user.click(within(form).getByRole("button", { name: "Simpan transaksi" }));
    await waitFor(() => expect(db.transactions.count()).resolves.toBe(2));
  });

  it("Dashboard: ketuk rekening memfilter Transaksi; ketuk transaksi membuka Edit; mode privasi menyamarkan saldo", async () => {
    const user = userEvent.setup();
    await db.transactions.add({
      id: "tx1", date: NOW, type: "expense", amount: 30_000,
      accountId: "cash", categoryId: "exp-1", description: "Sarapan", createdAt: NOW, updatedAt: NOW
    });
    await renderApp();

    // Mode privasi saldo
    await user.click(screen.getByRole("button", { name: "Mode privasi saldo" }));
    expect(screen.getAllByText("Rp ••••••").length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Mode privasi saldo" }));

    // Ketuk transaksi terbaru -> langsung edit
    await user.click(screen.getByRole("button", { name: "Edit transaksi: Sarapan" }));
    expect(await screen.findByRole("form", { name: "Edit transaksi" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Batal" }));

    // Ketuk rekening di Dashboard -> pindah ke Transaksi terfilter rekening tersebut
    await user.click(screen.getByRole("button", { name: "Filter transaksi rekening Tunai" }));
    await screen.findByLabelText("Cari transaksi");
    expect((screen.getByLabelText("Filter rekening") as HTMLSelectElement).value).toBe("cash");
  });

  it("Tema tampilan dapat diubah manual (Terang / Gelap / Sistem)", async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
    await user.click(screen.getByRole("button", { name: "Gelap" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Terang" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    await user.click(screen.getByRole("button", { name: "Sistem" }));
    expect(document.documentElement.getAttribute("data-theme")).toBeNull();
  });

  it("Hutang: centang 'Catat juga ke transaksi rekening' membuat transaksi rekening saat disimpan", async () => {
    const user = userEvent.setup();
    await renderApp();
    await user.click(screen.getByRole("button", { name: /^Hutang/ }));
    await user.click(screen.getByRole("button", { name: "Catat hutang" }));
    const form = await screen.findByRole("form", { name: "Catat hutang" });
    await user.type(within(form).getByLabelText("Berhutang ke siapa"), "Doni");
    await user.type(within(form).getByLabelText("Nominal (Rp)"), "250000");
    await user.click(within(form).getByLabelText("Catat juga ke transaksi rekening"));
    await user.click(within(form).getByRole("button", { name: "Simpan catatan" }));

    await waitFor(() => expect(db.debts.count()).resolves.toBe(1));
    expect(await db.transactions.count()).toBe(1);
    const tx = (await db.transactions.toArray())[0];
    expect(tx.type).toBe("income");
    expect(tx.amount).toBe(250_000);
  });

  it("BottomNav muncul saat viewport mobile (<= 720px)", async () => {
    vi.stubGlobal("matchMedia", vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 720px)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn()
    })));
    await renderApp();
    expect(screen.getByRole("navigation", { name: "Navigasi cepat" })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});

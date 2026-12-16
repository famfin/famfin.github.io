import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase } from "./db";
import { exportBackup } from "./backup";
import { getPeriodStartDay, setPeriodStartDay } from "./dateUtils";

const NOW = new Date();
const addTx = (id: string, description: string) =>
  db.transactions.add({ id, date: NOW, type: "expense", amount: 20_000, accountId: "cash", categoryId: "exp-1", description, createdAt: NOW, updatedAt: NOW });

let captured: Blob | undefined;

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  await db.delete(); await db.open(); await seedDatabase();
  captured = undefined;
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); setPeriodStartDay(1); });

async function confirmDialog(user: ReturnType<typeof userEvent.setup>, buttonName: string) {
  const dlg = await screen.findByRole("alertdialog");
  await user.click(within(dlg).getByRole("button", { name: buttonName }));
  return dlg;
}

describe("restore: salinan otomatis & Urungkan di UI", () => {
  it("restore -> salinan tampil di kartu Restore; 'Urungkan restore' mengembalikan data dan bisa dibalik lewat tombol kartu", async () => {
    const user = userEvent.setup();
    await addTx("kopi", "Kopi");
    await exportBackup();                 // backup hanya berisi "Kopi"
    const backupText = await captured!.text();
    await addTx("bakso", "Bakso");        // data setelah backup, belum di-backup

    render(<App />);
    await screen.findByText("Rekening Bank");
    await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
    expect(screen.queryByText(/Salinan otomatis sebelum restore terakhir/)).toBeNull();

    const input = document.querySelector<HTMLInputElement>('input[type="file"]:not([data-restore-mode])')!;
    await user.upload(input, new File([backupText], "b.json", { type: "application/json" }));
    const dlg1 = await confirmDialog(user, "Pulihkan");
    expect(dlg1.textContent).toMatch(/disimpan otomatis/);

    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Backup berhasil dipulihkan/));
    expect(await db.transactions.get("bakso")).toBeUndefined();
    expect((await screen.findByText(/Salinan otomatis sebelum restore terakhir/)).textContent).toMatch(/· 2 transaksi\./);

    // Urungkan lewat notifikasi (langsung menjalankan undo)
    await user.click(screen.getByRole("button", { name: "Urungkan restore" }));
    const dlgUndo = await confirmDialog(user, "Pulihkan");
    expect(dlgUndo.textContent).toMatch(/disimpan sebagai salinan baru/);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Data dikembalikan ke kondisi sebelum restore/));
    expect(await db.transactions.get("bakso")).toBeDefined();
    expect((await screen.findByText(/Salinan otomatis sebelum restore terakhir/)).textContent).toMatch(/· 1 transaksi\./);

    // Tombol di kartu: tukar lagi (kembali ke hasil restore)
    await user.click(screen.getByRole("button", { name: "Pulihkan data sebelum restore" }));
    const dlg2 = await confirmDialog(user, "Pulihkan");
    expect(dlg2.textContent).toMatch(/disimpan sebagai salinan baru/);
    await waitFor(() => expect(db.transactions.get("bakso")).resolves.toBeUndefined());
  });

  it("menolak di konfirmasi: tidak ada yang berubah dan tidak ada salinan", async () => {
    const user = userEvent.setup();
    await addTx("kopi", "Kopi");
    await exportBackup();
    const backupText = await captured!.text();
    await addTx("bakso", "Bakso");

    render(<App />);
    await screen.findByText("Rekening Bank");
    await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]:not([data-restore-mode])')!, new File([backupText], "b.json", { type: "application/json" }));
    await confirmDialog(user, "Batal");
    expect(await db.transactions.get("bakso")).toBeDefined();
    expect(screen.queryByText(/Salinan otomatis sebelum restore terakhir/)).toBeNull();
  });

  it("backup dengan tanggal mulai periode 25: tampilan periode langsung ikut, dan Urungkan mengembalikannya", async () => {
    const user = userEvent.setup();
    setPeriodStartDay(25);
    await exportBackup();
    const backupText = await captured!.text();
    setPeriodStartDay(1);

    render(<App />);
    await screen.findByText("Rekening Bank");
    await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
    const select = () => screen.getByLabelText("Mulai tanggal") as HTMLSelectElement;
    expect(select().value).toBe("1");

    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]:not([data-restore-mode])')!, new File([backupText], "b.json", { type: "application/json" }));
    await confirmDialog(user, "Pulihkan");
    await waitFor(() => expect(select().value).toBe("25"));
    expect(getPeriodStartDay()).toBe(25);

    await user.click(screen.getByRole("button", { name: "Urungkan restore" }));
    await confirmDialog(user, "Pulihkan");
    await waitFor(() => expect(select().value).toBe("1"));
    expect(getPeriodStartDay()).toBe(1);
  });
});

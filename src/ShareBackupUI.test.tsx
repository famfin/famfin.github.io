import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase } from "./db";
import { isEncryptedBackup } from "./backupCrypto";
import { getBackupEncryptPref, getLastBackupAt } from "./storage";
import { setPeriodStartDay } from "./dateUtils";

type NavAny = Record<string, unknown>;
const nav = navigator as unknown as NavAny;

function mockShare(share: (data: ShareData) => Promise<void> = async () => {}) {
  const fn = vi.fn(share);
  Object.defineProperty(navigator, "share", { value: fn, configurable: true, writable: true });
  Object.defineProperty(navigator, "canShare", { value: (d?: ShareData) => !!d?.files?.length, configurable: true, writable: true });
  return fn;
}
const clearShare = () => { delete nav.share; delete nav.canShare; };
const SHARE_BTN = { name: "Bagikan / simpan ke cloud" };

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  clearShare();
  await db.delete(); await db.open(); await seedDatabase();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); clearShare(); });

/** Klik Bagikan. Kalau file belum siap, UI minta tekan sekali lagi: helper ini menekan lagi, seperti pengguna sungguhan. */
async function clickShare(user: ReturnType<typeof userEvent.setup>, waitMs = 900) {
  await new Promise(r => setTimeout(r, waitMs)); // beri waktu file disiapkan di background (debounce 400 ms + build)
  await user.click(screen.getByRole("button", SHARE_BTN));
  const st = await waitFor(() => {
    const s = screen.queryByRole("status");
    const a = screen.queryByRole("alert");
    const called = (navigator as unknown as { share?: { mock?: { calls: unknown[] } } }).share?.mock?.calls.length;
    if (!(s || a || called)) throw new Error("belum ada hasil");
    return s;
  }, { timeout: 5000 });
  if (st?.textContent?.includes("File backup siap")) await user.click(screen.getByRole("button", SHARE_BTN));
}

async function openBackup(user: ReturnType<typeof userEvent.setup>) {
  render(<App />);
  await screen.findByText("Rekening Bank");
  await user.click(screen.getByRole("button", { name: "Backup & Restore" }));
  await screen.findByRole("button", { name: /Download backup/ });
}

describe("Backup: tombol Bagikan", () => {
  it("browser tanpa Web Share: tombol Bagikan tidak ada, Download tetap ada", async () => {
    const user = userEvent.setup();
    await openBackup(user);
    expect(screen.queryByRole("button", SHARE_BTN)).toBeNull();
    expect(screen.queryByText(/Bagikan membuka menu share HP/)).toBeNull();
  });

  it("browser dengan Web Share: tombol muncul; klik membagikan file dan mencatat waktu backup", async () => {
    const user = userEvent.setup();
    const share = mockShare();
    await openBackup(user);
    expect(screen.getByText(/Bagikan membuka menu share HP/)).toBeTruthy();
    expect(getLastBackupAt()).toBeNull();

    await clickShare(user);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    const file = (share.mock.calls[0][0] as ShareData).files![0];
    expect(file.name).toMatch(/^famfin-backup-.*\.json\.txt$/);
    expect(file.type).toBe("text/plain");
    expect(isEncryptedBackup(await file.text())).toBe(false);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Menu Bagikan selesai/));
    expect(screen.getByRole("status").textContent).toMatch(/benar-benar tersimpan/);
    expect(getLastBackupAt()).not.toBeNull();
    expect(getBackupEncryptPref()).toBe(false);
  });

  it("menu ditutup tanpa memilih tujuan: tidak ada notifikasi sukses, tidak dihitung backup, password tetap terisi", async () => {
    const user = userEvent.setup();
    const share = mockShare(async () => { throw new DOMException("batal", "AbortError"); });
    await openBackup(user);
    await user.type(screen.getByLabelText("Password backup (opsional)"), "rahasia123");
    await user.type(screen.getByLabelText("Ulangi password"), "rahasia123");
    await clickShare(user);
    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(getLastBackupAt()).toBeNull();
    expect((screen.getByLabelText("Password backup (opsional)") as HTMLInputElement).value).toBe("rahasia123");
  });

  it("browser menolak (NotAllowedError): pesan error tampil di kartu, bukan notifikasi sukses", async () => {
    const user = userEvent.setup();
    mockShare(async () => { throw new DOMException("x", "NotAllowedError"); });
    await openBackup(user);
    await clickShare(user);
    expect((await screen.findByRole("alert")).textContent).toMatch(/menolak membuka menu Bagikan/);
    expect(screen.queryByRole("status")).toBeNull();
    expect(getLastBackupAt()).toBeNull();
  });

  it("password beda: error validasi, menu tidak dibuka", async () => {
    const user = userEvent.setup();
    const share = mockShare();
    await openBackup(user);
    await user.type(screen.getByLabelText("Password backup (opsional)"), "rahasia123");
    await user.type(screen.getByLabelText("Ulangi password"), "rahasia124");
    await clickShare(user);
    expect((await screen.findByRole("alert")).textContent).toBe("Ulangi password tidak sama.");
    expect(share).not.toHaveBeenCalled();
  });

  it("dengan password: yang dibagikan file terenkripsi, isian dikosongkan, dan preferensi enkripsi tersimpan", async () => {
    const user = userEvent.setup();
    const share = mockShare();
    await openBackup(user);
    await user.type(screen.getByLabelText("Password backup (opsional)"), "rahasia123");
    await user.type(screen.getByLabelText("Ulangi password"), "rahasia123");
    await clickShare(user);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1), { timeout: 5000 });
    const file = (share.mock.calls[0][0] as ShareData).files![0];
    expect(file.name).toMatch(/-terenkripsi\.json\.txt$/);
    expect(isEncryptedBackup(await file.text())).toBe(true);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/terenkripsi.*simpan passwordnya terpisah/));
    expect((screen.getByLabelText("Password backup (opsional)") as HTMLInputElement).value).toBe("");
    expect(getBackupEncryptPref()).toBe(true);
  });

  it("file sudah disiapkan: klik langsung memanggil navigator.share() di tick yang sama (syarat user activation)", async () => {
    const user = userEvent.setup();
    const share = mockShare();
    await openBackup(user);
    await new Promise(r => setTimeout(r, 900)); // debounce + build di background
    fireEvent.click(screen.getByRole("button", SHARE_BTN));
    expect(share).toHaveBeenCalledTimes(1); // tanpa waitFor: harus sinkron
  });
});

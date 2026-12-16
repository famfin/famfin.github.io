import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within, waitFor, fireEvent, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import { db, seedDatabase } from "./db";
import { hasPin, setPin, verifyPin } from "./pinLock";
import { exportBackup } from "./backup";
import { isEncryptedBackup } from "./backupCrypto";
import { setBackupEncryptPref, getBackupEncryptPref } from "./storage";

type User = ReturnType<typeof userEvent.setup>;
const PIN = "246810";

let captured: Blob | undefined;
beforeEach(async () => {
  await db.delete(); await db.open(); localStorage.clear(); await seedDatabase();
  captured = undefined;
  vi.stubGlobal("confirm", vi.fn(() => true));
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function renderApp() {
  const r = render(<App />);
  await screen.findByText("Rekening Bank");
  return r;
}
async function openBackupPage(user: User) {
  await user.click(screen.getByRole("button", { name: /^Backup/ }));
  await screen.findByRole("heading", { level: 2, name: "Backup & restore" });
}
const typePin = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const lockInput = () => screen.getByLabelText("PIN") as HTMLInputElement;

describe("layar kunci PIN", () => {
  it("tanpa PIN: app langsung terbuka", async () => {
    await renderApp();
    expect(screen.queryByRole("form", { name: "Buka kunci" })).toBeNull();
  });

  it("dengan PIN: isi app TIDAK dirender; PIN salah ditolak; PIN benar membuka", async () => {
    await setPin(PIN, 1000);
    render(<App />);
    const form = await screen.findByRole("form", { name: "Buka kunci" });
    expect(screen.queryByText("Rekening Bank")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Backup/ })).toBeNull();

    typePin(lockInput(), "000000");
    expect((await within(form).findByRole("alert")).textContent).toMatch(/PIN salah\. 4 percobaan lagi/);
    expect(lockInput().value).toBe(""); // dikosongkan setelah salah
    expect(screen.queryByText("Rekening Bank")).toBeNull();

    typePin(lockInput(), PIN);
    await screen.findByText("Rekening Bank");
    expect(screen.queryByRole("form", { name: "Buka kunci" })).toBeNull();
  });

  it("input hanya menerima angka maksimal 6; tombol Buka nonaktif sebelum 6 digit", async () => {
    await setPin(PIN, 1000);
    render(<App />);
    await screen.findByRole("form", { name: "Buka kunci" });
    typePin(lockInput(), "12ab34");
    expect(lockInput().value).toBe("1234");
    expect((screen.getByRole("button", { name: "Buka" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("5 salah berturut-turut -> input dikunci sementara, PIN benar pun tidak bisa dicoba", async () => {
    await setPin(PIN, 1000);
    render(<App />);
    await screen.findByRole("form", { name: "Buka kunci" });
    for (let i = 0; i < 5; i++) {
      typePin(lockInput(), "000000");
      await waitFor(() => expect(lockInput().value).toBe(""));
    }
    const alert = await screen.findByText(/Terlalu banyak percobaan salah\. Coba lagi dalam \d+ detik/);
    expect(alert).toBeTruthy();
    await waitFor(() => expect(lockInput().disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Buka" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText("Rekening Bank")).toBeNull();
  });

  it("terkunci lagi setelah ditinggal >= 15 dtk; sebentar saja tidak mengunci", async () => {
    await setPin(PIN, 1000);
    render(<App />);
    typePin(await screen.findByLabelText("PIN"), PIN);
    await screen.findByText("Rekening Bank");

    let now = 5_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const setVisibility = (v: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };

    setVisibility("hidden"); now += 5_000; setVisibility("visible");
    expect(screen.queryByRole("form", { name: "Buka kunci" })).toBeNull(); // 5 dtk: aman
    expect(screen.getByText("Rekening Bank")).toBeTruthy();

    setVisibility("hidden"); now += 20_000; setVisibility("visible");
    await screen.findByRole("form", { name: "Buka kunci" });
    expect(screen.queryByText("Rekening Bank")).toBeNull();
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });

  it("setelah terkunci otomatis lalu PIN benar: kembali ke halaman yang tadi dibuka, bukan dashboard", async () => {
    await setPin(PIN, 1000);
    const user = userEvent.setup();
    render(<App />);
    typePin(await screen.findByLabelText("PIN"), PIN);
    await screen.findByText("Rekening Bank");
    await openBackupPage(user);

    let now = 9_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const setVisibility = (v: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    setVisibility("hidden"); now += 20_000; setVisibility("visible");
    await screen.findByRole("form", { name: "Buka kunci" });
    expect(screen.queryByRole("heading", { level: 2, name: "Backup & restore" })).toBeNull(); // isi tetap tidak dirender

    typePin(lockInput(), PIN);
    await screen.findByRole("heading", { level: 2, name: "Backup & restore" });
    await screen.findByRole("button", { name: /^Backup/ }); // tunggu AppContent selesai memuat data sebelum test berakhir
    await new Promise(r => setTimeout(r, 100));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  });
});

describe("pengaturan PIN di halaman Backup", () => {
  it("aktifkan: validasi, lalu tersimpan; buka ulang app -> terkunci", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderApp();
    await openBackupPage(user);
    expect(screen.getByText("PIN belum aktif")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Aktifkan PIN" }));
    const form = await screen.findByRole("form", { name: "Aktifkan PIN" });

    typePin(within(form).getByLabelText("PIN baru"), "123");
    typePin(within(form).getByLabelText("Ulangi PIN baru"), "123");
    await user.click(within(form).getByRole("button", { name: "Simpan PIN" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/tepat 6 angka/);

    typePin(within(form).getByLabelText("PIN baru"), PIN);
    typePin(within(form).getByLabelText("Ulangi PIN baru"), "111111");
    await user.click(within(form).getByRole("button", { name: "Simpan PIN" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/tidak sama/);
    expect(hasPin()).toBe(false);

    typePin(within(form).getByLabelText("Ulangi PIN baru"), PIN);
    await user.click(within(form).getByRole("button", { name: "Simpan PIN" }));
    await waitFor(() => expect(hasPin()).toBe(true));
    await screen.findByText("PIN aktif");
    expect(localStorage.getItem("family_finance_pin")).not.toContain(PIN);

    unmount(); cleanup();
    render(<App />);
    await screen.findByRole("form", { name: "Buka kunci" });
  });

  it("ubah PIN: PIN lama wajib benar; PIN lama berhenti berlaku, yang baru berlaku", async () => {
    await setPin(PIN, 1000);
    const user = userEvent.setup();
    render(<App />);
    typePin(await screen.findByLabelText("PIN"), PIN);
    await screen.findByText("Rekening Bank");
    await openBackupPage(user);
    await user.click(screen.getByRole("button", { name: "Ubah PIN" }));
    const form = await screen.findByRole("form", { name: "Ubah PIN" });

    typePin(within(form).getByLabelText("PIN lama"), "000000");
    typePin(within(form).getByLabelText("PIN baru"), "135790");
    typePin(within(form).getByLabelText("Ulangi PIN baru"), "135790");
    await user.click(within(form).getByRole("button", { name: "Simpan PIN" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/PIN lama salah/);
    expect((await verifyPin("135790")).ok).toBe(false);

    typePin(within(form).getByLabelText("PIN lama"), PIN);
    await user.click(within(form).getByRole("button", { name: "Simpan PIN" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Ubah PIN" })).toBeNull());
    expect((await verifyPin(PIN)).ok).toBe(false);
    expect((await verifyPin("135790")).ok).toBe(true);
  });

  it("matikan PIN: butuh PIN lama yang benar", async () => {
    await setPin(PIN, 1000);
    const user = userEvent.setup();
    render(<App />);
    typePin(await screen.findByLabelText("PIN"), PIN);
    await screen.findByText("Rekening Bank");
    await openBackupPage(user);
    await user.click(screen.getByRole("button", { name: "Matikan PIN" }));
    const form = await screen.findByRole("form", { name: "Matikan PIN" });

    typePin(within(form).getByLabelText("PIN lama"), "000000");
    await user.click(within(form).getByRole("button", { name: "Matikan PIN" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/PIN lama salah/);
    expect(hasPin()).toBe(true);

    typePin(within(form).getByLabelText("PIN lama"), PIN);
    await user.click(within(form).getByRole("button", { name: "Matikan PIN" }));
    await waitFor(() => expect(hasPin()).toBe(false));
    await screen.findByText("PIN belum aktif");
  });
});

describe("backup terenkripsi di UI", () => {
  it("password pendek / tidak sama ditolak tanpa mengunduh; password benar menghasilkan file terenkripsi", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openBackupPage(user);
    const pass = screen.getByLabelText("Password backup (opsional)");

    await user.type(pass, "pendek");
    await user.click(screen.getByRole("button", { name: /Download backup/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/minimal 8/);
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    await user.clear(pass); await user.type(pass, "rahasia123");
    await user.type(await screen.findByLabelText("Ulangi password"), "rahasia124");
    await user.click(screen.getByRole("button", { name: /Download backup/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/tidak sama/);
    expect(URL.createObjectURL).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Ulangi password")); await user.type(screen.getByLabelText("Ulangi password"), "rahasia123");
    await user.click(screen.getByRole("button", { name: /Download backup/ }));
    await waitFor(() => expect(captured).toBeDefined(), { timeout: 8000 });
    const text = await captured!.text();
    expect(isEncryptedBackup(text)).toBe(true);
    expect(text).not.toContain("Rekening Bank");
    expect(getBackupEncryptPref()).toBe(true);
    await waitFor(() => expect((screen.getByLabelText("Password backup (opsional)") as HTMLInputElement).value).toBe("")); // password dibersihkan
  }, 15000);

  it("tanpa password: backup biasa seperti sebelumnya", async () => {
    const user = userEvent.setup();
    await renderApp();
    await openBackupPage(user);
    await user.click(screen.getByRole("button", { name: /Download backup/ }));
    await waitFor(() => expect(captured).toBeDefined());
    expect(isEncryptedBackup(await captured!.text())).toBe(false);
    expect(getBackupEncryptPref()).toBe(false);
  });

  it("banner 'Backup sekarang': kalau backup terakhir terenkripsi, tidak membuat file polos, malah ke halaman Backup", async () => {
    await db.transactions.add({ id: "t", date: new Date(), type: "expense", amount: 1000, accountId: "cash", categoryId: "exp-1", description: "x", createdAt: new Date(), updatedAt: new Date() });
    setBackupEncryptPref(true);
    const user = userEvent.setup();
    await renderApp();
    await user.click(await screen.findByRole("button", { name: /Backup sekarang/ }));
    await screen.findByRole("heading", { level: 2, name: "Backup & restore" });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("restore file terenkripsi: minta password; salah -> pesan & data utuh; benar -> data pulih", async () => {
    await exportBackup("rahasia123", 1000);
    const encrypted = await captured!.text();
    await db.accounts.clear();
    await db.accounts.add({ id: "keep", name: "Dipertahankan", type: "cash", initialBalance: 1, isActive: true, createdAt: new Date() });

    const user = userEvent.setup();
    const { container } = render(<App />);
    await screen.findByText("Dipertahankan");
    await openBackupPage(user);
    const input = container.querySelector('input[type="file"]:not([data-restore-mode])') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File([encrypted], "b.json", { type: "application/json" })] } });
    const dlg = await screen.findByRole("alertdialog");
    await user.click(within(dlg).getByRole("button", { name: "Pulihkan" }));

    const form = await screen.findByRole("form", { name: "Password backup" });
    await user.type(within(form).getByLabelText("Password backup"), "salah12345");
    await user.click(within(form).getByRole("button", { name: "Pulihkan" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Password salah/);
    expect((await db.accounts.toArray()).map(a => a.id)).toEqual(["keep"]);

    await user.clear(within(form).getByLabelText("Password backup"));
    await user.type(within(form).getByLabelText("Password backup"), "rahasia123");
    await user.click(within(form).getByRole("button", { name: "Pulihkan" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Password backup" })).toBeNull());
    await waitFor(async () => expect((await db.accounts.toArray()).some(a => a.name === "Rekening Bank")).toBe(true));
    expect(await db.accounts.get("keep")).toBeUndefined();
  });
});

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db, seedDatabase } from "./db";
import { clearDriveSession } from "./driveSession";

const cfg = vi.hoisted(() => ({ configured: true }));
vi.mock("./driveAuth", () => ({
  isDriveConfigured: () => cfg.configured,
  withToken: <T,>(op: (t: string) => Promise<T>) => op("tok"),
  revokeSession: async () => false
}));
// Drive palsu sederhana: kosong -> create; selanjutnya menyimpan isi.
let stored: string | null = null;
function fakeFetch() {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const m = init.method ?? "GET";
    const meta = { id: "f", modifiedTime: "2026-12-05T00:00:00Z", md5Checksum: `m${stored?.length ?? 0}` };
    if (m === "GET" && url.includes("/about")) return new Response(JSON.stringify({ user: { emailAddress: "a@b.id" } }));
    if (m === "GET" && url.includes("/files?")) return new Response(JSON.stringify({ files: stored ? [meta] : [] }));
    if (m === "POST") { stored = (init.body as string).split("Content-Type: application/json\r\n\r\n")[1].split("\r\n--")[0]; return new Response(JSON.stringify({ ...meta, md5Checksum: `m${stored.length}` })); }
    return new Response("{}", { status: 400 });
  }));
}

import { DriveSyncCard } from "./DriveSyncCard";

beforeEach(async () => {
  cfg.configured = true; stored = null; localStorage.clear(); clearDriveSession();
  for (const t of [db.accounts, db.categories, db.transactions, db.budgetItems, db.recurringRules, db.savingsGoals, db.debts, db.debtPayments]) await t.clear();
  await seedDatabase();
  fakeFetch();
});
afterEach(() => { vi.unstubAllGlobals(); });

const setup = () => {
  const props = { flash: vi.fn(), onDataReplaced: vi.fn(async () => {}), onBackupDone: vi.fn() };
  render(<DriveSyncCard {...props} />);
  return props;
};

describe("kartu Sinkron Google Drive", () => {
  it("tanpa Client ID: menjelaskan cara mengaktifkan, tidak ada tombol sync", () => {
    cfg.configured = false;
    setup();
    expect(screen.getByText(/VITE_GOOGLE_CLIENT_ID/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /sync/i })).toBeNull();
  });

  it("validasi password: terlalu pendek dan konfirmasi tidak sama ditolak tanpa menyentuh jaringan", async () => {
    const user = userEvent.setup();
    setup();
    await user.type(screen.getByLabelText("Password sinkron"), "pendek");
    await user.type(screen.getByLabelText("Ulangi password"), "pendek");
    await user.click(screen.getByRole("button", { name: /Hubungkan & sync/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Password sinkron minimal 8/);
    await user.clear(screen.getByLabelText("Password sinkron")); await user.type(screen.getByLabelText("Password sinkron"), "panjang-aman-1");
    await user.click(screen.getByRole("button", { name: /Hubungkan & sync/ }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Ulangi password tidak sama/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("hubungkan pertama kali: mengunggah, mencatat backup, menampilkan status terhubung dan email", async () => {
    const user = userEvent.setup();
    const p = setup();
    await user.type(screen.getByLabelText("Password sinkron"), "panjang-aman-1");
    await user.type(screen.getByLabelText("Ulangi password"), "panjang-aman-1");
    await user.click(screen.getByRole("button", { name: /Hubungkan & sync/ }));
    await waitFor(() => expect(p.flash).toHaveBeenCalledWith(expect.stringMatching(/Sync berhasil: data perangkat ini sudah tersimpan/)));
    expect(p.onBackupDone).toHaveBeenCalledTimes(1);
    expect(stored).toContain('"encrypted": true');
    expect(await screen.findByText(/Terhubung: a@b.id/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sync sekarang/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Putuskan/ })).toBeTruthy();
    expect(localStorage.getItem("famfin_drive_connected")).toBe("1");
    expect(JSON.stringify({ ...localStorage })).not.toContain("panjang-aman-1");   // password tidak pernah disimpan
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db, seedDatabase } from "./db";
import { canShareBackupFiles, exportBackup, importBackup, shareBackup } from "./backup";
import { isEncryptedBackup } from "./backupCrypto";
import { getLastBackupAt } from "./storage";
import { getPeriodStartDay, setPeriodStartDay } from "./dateUtils";

type NavAny = Record<string, unknown>;
const nav = navigator as unknown as NavAny;

function mockShare(opts: { canShareTypes?: string[]; share?: (data: ShareData) => Promise<void> } = {}) {
  const share = vi.fn(opts.share ?? (async () => {}));
  const types = opts.canShareTypes ?? ["application/json", "text/plain"];
  const canShare = vi.fn((data?: ShareData) => !!data?.files?.length && data.files.every(f => types.includes(f.type)));
  Object.defineProperty(navigator, "share", { value: share, configurable: true, writable: true });
  Object.defineProperty(navigator, "canShare", { value: canShare, configurable: true, writable: true });
  return { share, canShare };
}
const clearShare = () => { delete nav.share; delete nav.canShare; };

let captured: Blob | undefined;

beforeEach(async () => {
  localStorage.clear();
  setPeriodStartDay(1);
  clearShare();
  await db.delete(); await db.open(); await seedDatabase();
  captured = undefined;
  URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); clearShare(); setPeriodStartDay(1); });

const sharedFile = (m: ReturnType<typeof mockShare>) => (m.share.mock.calls[0][0] as ShareData).files![0];

describe("canShareBackupFiles", () => {
  it("false kalau browser tidak punya share/canShare", () => {
    expect(canShareBackupFiles()).toBe(false);
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    expect(canShareBackupFiles()).toBe(false); // canShare masih tidak ada
  });
  it("true kalau canShare menerima file; false kalau menolak semua jenis; tidak melempar kalau canShare melempar", () => {
    mockShare();
    expect(canShareBackupFiles()).toBe(true);
    clearShare(); mockShare({ canShareTypes: [] });
    expect(canShareBackupFiles()).toBe(false);
    clearShare();
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    Object.defineProperty(navigator, "canShare", { value: () => { throw new TypeError("x"); }, configurable: true });
    expect(canShareBackupFiles()).toBe(false);
  });
});

describe("shareBackup", () => {
  it("membuka menu Bagikan dengan file .json.txt (text/plain) yang isinya sama dengan backup unduhan, lalu mencatat waktu backup", async () => {
    setPeriodStartDay(25);
    const m = mockShare();
    const at = await shareBackup();
    // Dicek sekarang, sebelum exportBackup() di bawah ikut mencatat waktu backup lagi.
    expect(at).toBeInstanceOf(Date);
    expect(getLastBackupAt()?.getTime()).toBe(at!.getTime());
    expect(m.share).toHaveBeenCalledTimes(1);
    const call = m.share.mock.calls[0][0] as ShareData;
    expect(call.title).toBe("Backup FamFin");
    const file = call.files![0];
    expect(file.name).toMatch(/^famfin-backup-\d{4}-\d{2}-\d{2}\.json\.txt$/);
    expect(file.type).toBe("text/plain");
    const shared = JSON.parse(await file.text());
    expect(shared.settings).toEqual({ periodStartDay: 25 });
    expect(shared.app).toBe("FamFin");

    await exportBackup();
    const downloaded = JSON.parse(await captured!.text());
    expect({ ...shared, exportedAt: 0 }).toEqual({ ...downloaded, exportedAt: 0 });
  });

  it("dengan password: file terenkripsi, bernama -terenkripsi, dan bisa dipulihkan lewat restore biasa", async () => {
    const m = mockShare();
    await shareBackup("rahasia123", 1000);
    const file = sharedFile(m);
    expect(file.name).toMatch(/-terenkripsi\.json\.txt$/);
    expect(isEncryptedBackup(await file.text())).toBe(true);
    setPeriodStartDay(7);
    await importBackup(file, "rahasia123");
    expect(getPeriodStartDay()).toBe(1); // dibawa dari isi backup, bukan dari pengaturan sebelum restore
  });

  it("selalu text/plain walau browser juga menerima application/json (JSON diblokir Web Share di Chromium)", async () => {
    const m = mockShare({ canShareTypes: ["application/json", "text/plain"] });
    await shareBackup();
    const file = sharedFile(m);
    expect(file.type).toBe("text/plain");
    expect(file.name).toMatch(/\.json\.txt$/);
    expect(JSON.parse(await file.text()).app).toBe("FamFin");
  });

  it("menu ditutup tanpa memilih (AbortError): mengembalikan null dan TIDAK mencatat backup", async () => {
    mockShare({ share: async () => { throw new DOMException("dibatalkan", "AbortError"); } });
    expect(await shareBackup()).toBeNull();
    expect(getLastBackupAt()).toBeNull();
  });

  it("NotAllowedError dan galat lain: pesan berbahasa Indonesia, tidak mencatat backup", async () => {
    mockShare({ share: async () => { throw new DOMException("x", "NotAllowedError"); } });
    await expect(shareBackup()).rejects.toThrow(/menolak membuka menu Bagikan/);
    clearShare();
    mockShare({ share: async () => { throw new Error("boom"); } });
    await expect(shareBackup()).rejects.toThrow(/Gagal membuka menu Bagikan/);
    expect(getLastBackupAt()).toBeNull();
  });

  it("browser tidak mendukung: melempar pesan jelas dan tidak mencatat backup", async () => {
    await expect(shareBackup()).rejects.toThrow(/tidak mendukung Bagikan file/);
    expect(getLastBackupAt()).toBeNull();
  });

  it("password terlalu pendek: gagal sebelum menu dibuka", async () => {
    const m = mockShare();
    await expect(shareBackup("pendek", 1000)).rejects.toThrow();
    expect(m.share).not.toHaveBeenCalled();
    expect(getLastBackupAt()).toBeNull();
  });
});

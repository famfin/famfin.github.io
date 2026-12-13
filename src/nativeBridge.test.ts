import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  writeFile: vi.fn(),
  getUri: vi.fn(),
  share: vi.fn(),
  addListener: vi.fn(),
  exitApp: vi.fn(),
  setStyle: vi.fn()
}));
vi.mock("@capacitor/filesystem", () => ({ Filesystem: { writeFile: h.writeFile, getUri: h.getUri } }));
vi.mock("@capacitor/share", () => ({ Share: { share: h.share } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: h.addListener, exitApp: h.exitApp } }));
// @capacitor/core asli menimpa window.Capacitor.getPlatform saat dievaluasi (jsdom = "web"), jadi di tes ini dimock penuh.
vi.mock("@capacitor/core", () => ({ SystemBars: { setStyle: h.setStyle } }));

import { initNativeAndroid, isNativeAndroid, shareNativeTextFile } from "./nativeBridge";
import { canShareBackupFiles, exportBackup, shareBackup } from "./backup";
import { downloadCsv } from "./reportCsv";
import { checkPersisted } from "./storage";
import { db, seedDatabase } from "./db";

function setCap(value: unknown) {
  (window as unknown as { Capacitor?: unknown }).Capacitor = value;
}
const android = { isNativePlatform: () => true, getPlatform: () => "android" };
const flush = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => {
  h.writeFile.mockReset().mockResolvedValue({ uri: "file:///cache/a.json" });
  h.getUri.mockReset().mockResolvedValue({ uri: "file:///cache/a.json" });
  h.share.mockReset().mockResolvedValue({});
  h.addListener.mockReset().mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) });
  h.exitApp.mockReset().mockResolvedValue(undefined);
  h.setStyle.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  vi.restoreAllMocks();
});

describe("nativeBridge (Android Capacitor)", () => {
  it("mengembalikan false di browser web biasa", () => {
    expect(isNativeAndroid()).toBe(false);
  });

  it("mengembalikan true saat runtime Android Capacitor aktif; tombol Back dan status bar terpasang", async () => {
    setCap(android);
    expect(isNativeAndroid()).toBe(true);
    expect(canShareBackupFiles()).toBe(true);
    expect(await checkPersisted()).toBe("granted");

    const onBack = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const cleanup = initNativeAndroid(onBack);
    await vi.waitFor(() => expect(h.addListener).toHaveBeenCalledWith("backButton", expect.any(Function)));
    await vi.waitFor(() => expect(h.setStyle).toHaveBeenCalledWith({ style: "LIGHT" }));

    const cb = h.addListener.mock.calls[0][1] as () => void;
    cb();
    expect(h.exitApp).not.toHaveBeenCalled();
    cb();
    expect(h.exitApp).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("REGRESI: addListener yang mengembalikan handle biasa (bukan Promise) tidak membuat app crash", async () => {
    const remove = vi.fn();
    h.addListener.mockReturnValue({ remove });
    setCap(android);
    let cleanup: () => void = () => {};
    expect(() => { cleanup = initNativeAndroid(() => true); }).not.toThrow();
    await vi.waitFor(() => expect(h.addListener).toHaveBeenCalledTimes(1));
    await flush();
    cleanup();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("REGRESI: objek lama di Capacitor.Plugins diabaikan; yang dipakai selalu plugin hasil import", async () => {
    const legacyAddListener = vi.fn(() => ({ remove: () => {} }));
    const legacyShare = vi.fn().mockResolvedValue(undefined);
    setCap({ ...android, Plugins: { App: { addListener: legacyAddListener }, Share: { share: legacyShare }, Filesystem: {} } });

    expect(() => initNativeAndroid(() => true)).not.toThrow();
    await vi.waitFor(() => expect(h.addListener).toHaveBeenCalledTimes(1));
    expect(legacyAddListener).not.toHaveBeenCalled();

    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("shared");
    expect(legacyShare).not.toHaveBeenCalled();
    expect(h.share).toHaveBeenCalledTimes(1);
  });

  it("cleanup sebelum plugin selesai dimuat: listener tidak pernah dipasang", async () => {
    setCap(android);
    initNativeAndroid(() => true)();
    await flush(); await flush();
    expect(h.addListener).not.toHaveBeenCalled();
  });

  it("shareNativeTextFile menulis ke cache dan membuka Share plugin; pembatalan tidak error", async () => {
    h.share.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("Share canceled"));
    setCap(android);

    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("shared");
    expect(h.writeFile).toHaveBeenCalledWith({
      path: "a.json",
      data: "{}",
      directory: "CACHE",
      encoding: "utf8",
      recursive: true
    });
    expect(h.share).toHaveBeenCalledWith({ title: "Backup", url: "file:///cache/a.json", dialogTitle: "Backup" });
    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("cancelled");
  });

  it("kegagalan Share menampilkan alasan aslinya di pesan error backup", async () => {
    await db.delete(); await db.open(); await seedDatabase(); localStorage.clear();
    h.share.mockRejectedValue(new Error("FileProvider tidak ditemukan"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    setCap(android);
    await expect(shareBackup()).rejects.toThrow(/FileProvider tidak ditemukan/);
  });

  it("exportBackup, shareBackup, dan downloadCsv memakai bridge native saat di Android", async () => {
    await db.delete(); await db.open(); await seedDatabase(); localStorage.clear();
    setCap(android);

    await exportBackup();
    expect(h.writeFile).toHaveBeenCalledTimes(1);
    expect(await shareBackup()).toBeInstanceOf(Date);
    expect(await downloadCsv("laporan.csv", "a;b\r\n")).toBe(true);
    expect(h.writeFile).toHaveBeenCalledTimes(3);
  });
});

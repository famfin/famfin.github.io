import { afterEach, describe, expect, it, vi } from "vitest";
import { initNativeAndroid, isNativeAndroid, shareNativeTextFile } from "./nativeBridge";
import { canShareBackupFiles, exportBackup, shareBackup } from "./backup";
import { downloadCsv } from "./reportCsv";
import { checkPersisted } from "./storage";
import { db, seedDatabase } from "./db";

function setCap(value: unknown) {
  (window as unknown as { Capacitor?: unknown }).Capacitor = value;
}

afterEach(() => {
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  vi.restoreAllMocks();
});

describe("nativeBridge (Android Capacitor)", () => {
  it("mengembalikan false di browser web biasa", () => {
    expect(isNativeAndroid()).toBe(false);
  });

  it("mengembalikan true saat runtime Android Capacitor aktif", async () => {
    const setStyle = vi.fn().mockResolvedValue(undefined);
    const addListener = vi.fn().mockResolvedValue({ remove: vi.fn().mockResolvedValue(undefined) });
    const exitApp = vi.fn().mockResolvedValue(undefined);
    setCap({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { App: { addListener, exitApp }, SystemBars: { setStyle } }
    });

    expect(isNativeAndroid()).toBe(true);
    expect(canShareBackupFiles()).toBe(true);
    expect(await checkPersisted()).toBe("granted");

    const onBack = vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
    const cleanup = initNativeAndroid(onBack);
    expect(setStyle).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(addListener).toHaveBeenCalledWith("backButton", expect.any(Function));

    const cb = addListener.mock.calls[0][1] as () => void;
    cb();
    expect(exitApp).not.toHaveBeenCalled();
    cb();
    expect(exitApp).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("shareNativeTextFile menulis ke cache dan membuka Share plugin; pembatalan tidak error", async () => {
    const writeFile = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
    const getUri = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
    const share = vi.fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("Share canceled"));
    setCap({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { Filesystem: { writeFile, getUri }, Share: { share } }
    });

    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("shared");
    expect(writeFile).toHaveBeenCalledWith({
      path: "a.json",
      data: "{}",
      directory: "CACHE",
      encoding: "utf8",
      recursive: true
    });
    expect(share).toHaveBeenCalledWith({ title: "Backup", url: "file:///cache/a.json", dialogTitle: "Backup" });
    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("cancelled");
  });

  it("exportBackup, shareBackup, dan downloadCsv memakai bridge native saat di Android", async () => {
    await db.delete();
    await db.open();
    await seedDatabase();
    localStorage.clear();

    const writeFile = vi.fn().mockResolvedValue({ uri: "file:///cache/x" });
    const getUri = vi.fn().mockResolvedValue({ uri: "file:///cache/x" });
    const share = vi.fn().mockResolvedValue({});
    setCap({
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: { Filesystem: { writeFile, getUri }, Share: { share } }
    });

    await exportBackup();
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(await shareBackup()).toBeInstanceOf(Date);
    expect(await downloadCsv("laporan.csv", "a;b\r\n")).toBe(true);
    expect(writeFile).toHaveBeenCalledTimes(3);
  });
});

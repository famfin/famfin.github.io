import { afterEach, describe, expect, it, vi } from "vitest";

const writeFile = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
const getUri = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
const share = vi.fn().mockResolvedValue({});
vi.mock("@capacitor/filesystem", () => ({ Filesystem: { writeFile, getUri } }));
vi.mock("@capacitor/share", () => ({ Share: { share } }));

import { shareNativeTextFile } from "./nativeBridge";

afterEach(() => { delete (window as unknown as { Capacitor?: unknown }).Capacitor; });

describe("nativeBridge: plugin belum terdaftar di Capacitor.Plugins (kasus APK sungguhan)", () => {
  it("memuat paket plugin lewat import dan tetap berhasil membagikan file", async () => {
    (window as unknown as { Capacitor: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => "android", Plugins: {} };
    expect(await shareNativeTextFile("a.json", "{}", "Backup")).toBe("shared");
    expect(writeFile).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ title: "Backup", url: "file:///cache/a.json", dialogTitle: "Backup" });
  });
});

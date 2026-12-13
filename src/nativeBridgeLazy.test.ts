import { afterEach, describe, expect, it, vi } from "vitest";

const writeFile = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
const getUri = vi.fn().mockResolvedValue({ uri: "file:///cache/a.json" });
const share = vi.fn().mockResolvedValue({});
// Meniru proxy plugin Capacitor asli: melempar kalau dicek `.then` (terjadi bila proxy dikembalikan lewat Promise).
const guard = <T extends object>(o: T): T => new Proxy(o, { get(t, p) { if (p === "then") throw new Error('"Plugin.then()" is not implemented on android'); return (t as Record<PropertyKey, unknown>)[p]; } });
vi.mock("@capacitor/filesystem", () => ({ Filesystem: guard({ writeFile, getUri }) }));
vi.mock("@capacitor/share", () => ({ Share: guard({ share }) }));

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

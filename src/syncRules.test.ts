import { describe, expect, it } from "vitest";
import { planSync, type SyncState } from "./syncRules";

const state: SyncState = { remoteMarker: "r1", localHash: "h1", at: "2026-12-05T00:00:00.000Z" };
const plan = (o: Partial<Parameters<typeof planSync>[0]>) => planSync({ remote: "r1", state, localHash: "h1", localEmpty: false, ...o });

describe("planSync", () => {
  it("belum ada file di Drive -> unggah (apa pun status lokal)", () => {
    expect(plan({ remote: null, state: null })).toEqual({ action: "upload" });
    expect(plan({ remote: null })).toEqual({ action: "upload" });
  });
  it("perangkat baru + Drive berisi: kosong -> unduh; sudah berisi -> pengguna memilih", () => {
    expect(plan({ state: null, localEmpty: true })).toEqual({ action: "download" });
    expect(plan({ state: null, localEmpty: false })).toEqual({ action: "choose", reason: "first" });
  });
  it("tidak ada yang berubah -> noop", () => expect(plan({})).toEqual({ action: "noop" }));
  it("hanya lokal berubah -> unggah; hanya Drive berubah -> unduh", () => {
    expect(plan({ localHash: "h2" })).toEqual({ action: "upload" });
    expect(plan({ remote: "r2" })).toEqual({ action: "download" });
  });
  it("dua-duanya berubah -> pilih (tidak pernah menimpa diam-diam)", () => {
    expect(plan({ remote: "r2", localHash: "h2" })).toEqual({ action: "choose", reason: "both-changed" });
  });
});

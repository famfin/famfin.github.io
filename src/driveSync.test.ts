import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { db, seedDatabase } from "./db";
import { WrongPassphraseError } from "./backupCrypto";
import { DriveAuthError, DriveError, SYNC_FILE_NAME } from "./driveApi";
import { clearDriveSession, getSessionPassphrase, getToken, setSessionPassphrase, setToken } from "./driveSession";
import { SyncConflictError, describeSyncError, disconnectLocal, deleteRemote, hasUnsyncedChanges, isConnected, pullRemote, pushLocal, readSyncState, setConnected, syncNow } from "./driveSync";

const PASS = "sandi-sinkron-1";
const FAST = 1000;
const ctx = { token: "tok", passphrase: PASS, iterations: FAST };

// Drive palsu: meniru endpoint yang dipakai driveApi (list/get/create/update/delete) di memori.
interface Fake { content: string | null; id: string; version: number; calls: string[]; failNext?: number; beforeWrite?: () => void }
function installFakeDrive(): Fake {
  const f: Fake = { content: null, id: "file1", version: 0, calls: [] };
  const marker = () => `md5-${f.version}`;
  const meta = () => ({ id: f.id, modifiedTime: "2026-12-05T00:00:00Z", md5Checksum: marker() });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    f.calls.push(`${method} ${url.split("?")[0].replace("https://www.googleapis.com", "")}`);
    if (f.failNext) { const s = f.failNext; f.failNext = 0; return json({ error: { message: "x" } }, s); }
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    if (method === "GET" && url.includes("/files?")) return json({ files: f.content === null ? [] : [meta()] });
    if (method === "GET" && url.includes("alt=media")) return new Response(f.content ?? "", { status: f.content === null ? 404 : 200 });
    if (method === "POST") {
      f.beforeWrite?.();
      const body = init.body as string;
      expect(body).toContain(`"name":"${SYNC_FILE_NAME}"`);
      expect(body).toContain('"parents":["appDataFolder"]');
      f.content = body.split("Content-Type: application/json\r\n\r\n")[1].split("\r\n--")[0]; f.version++;
      return json(meta());
    }
    if (method === "PATCH") { f.beforeWrite?.(); f.content = init.body as string; f.version++; return json(meta()); }
    if (method === "DELETE") { f.content = null; return new Response(null, { status: 204 }); }
    return json({}, 400);
  }));
  return f;
}

async function wipeDevice() {
  for (const t of [db.accounts, db.categories, db.transactions, db.budgetItems, db.recurringRules, db.savingsGoals, db.debts, db.debtPayments]) await t.clear();
  localStorage.clear();
  await seedDatabase();
}
const addTx = (id: string, description: string) => db.transactions.add({ id, date: new Date("2026-12-01T00:00:00"), type: "expense", amount: 15000, accountId: "cash", categoryId: "exp-1", description, createdAt: new Date(), updatedAt: new Date() });

let drive: Fake;
beforeEach(async () => { await wipeDevice(); drive = installFakeDrive(); clearDriveSession(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("sinkron Drive (isi data)", () => {
  it("sync pertama tanpa file di Drive: mengunggah snapshot TERENKRIPSI, lalu sync ulang = noop", async () => {
    await addTx("t1", "rahasia-bakso-12345");
    const r = await syncNow(ctx);
    expect(r.kind).toBe("uploaded");
    expect(drive.content).not.toBeNull();
    expect(drive.content).not.toContain("rahasia-bakso-12345");   // tidak ada teks polos di Drive
    expect(JSON.parse(drive.content!).encrypted).toBe(true);
    expect(readSyncState()).not.toBeNull();
    expect((await syncNow(ctx)).kind).toBe("noop");
    expect(drive.calls.filter(c => c.startsWith("POST")).length).toBe(1);
  });

  it("perubahan lokal -> memperbarui file yang sama (PATCH), bukan membuat file baru", async () => {
    await syncNow(ctx);
    expect(await hasUnsyncedChanges()).toBe(false);
    await addTx("t1", "belanja");
    expect(await hasUnsyncedChanges()).toBe(true);
    expect((await syncNow(ctx)).kind).toBe("uploaded");
    expect(drive.calls.some(c => c.startsWith("PATCH"))).toBe(true);
    expect(drive.calls.filter(c => c.startsWith("POST")).length).toBe(1);
    expect(await hasUnsyncedChanges()).toBe(false);
  });

  it("perangkat B yang baru: mengunduh data dari Drive; sesudahnya noop", async () => {
    await addTx("t1", "makan siang");
    await syncNow(ctx);                       // perangkat A
    await wipeDevice();                       // perangkat B (kosong)
    const r = await syncNow(ctx);
    expect(r.kind).toBe("downloaded");
    expect((await db.transactions.toArray()).map(t => t.description)).toEqual(["makan siang"]);
    expect((await syncNow(ctx)).kind).toBe("noop");
  });

  it("Drive lebih baru dan lokal tidak berubah -> unduh; lokal berubah dan Drive sama -> unggah", async () => {
    await syncNow(ctx);
    await addTx("t1", "dari A"); await syncNow(ctx);          // A mengunggah
    const stateA = readSyncState()!;
    await wipeDevice();                                       // B
    await syncNow(ctx);                                       // B unduh
    await addTx("t2", "dari B");
    expect((await syncNow(ctx)).kind).toBe("uploaded");       // B unggah
    expect(readSyncState()!.remoteMarker).not.toBe(stateA.remoteMarker);
  });

  it("dua sisi berubah -> minta pilihan, TIDAK menimpa apa pun", async () => {
    await syncNow(ctx);
    await addTx("t1", "versi A"); await syncNow(ctx);
    const remoteAfterA = drive.content;
    const stateA = readSyncState()!;
    // Perangkat B pernah sync sebelum A mengunggah, lalu berubah offline:
    await db.transactions.clear();
    localStorage.setItem("famfin_drive_sync_state", JSON.stringify({ ...stateA, remoteMarker: "md5-1" }));
    await addTx("t9", "versi B");
    const r = await syncNow(ctx);
    expect(r).toMatchObject({ kind: "choose", reason: "both-changed" });
    expect(drive.content).toBe(remoteAfterA);
    expect((await db.transactions.toArray()).map(t => t.description)).toEqual(["versi B"]);
    // pilihan "pakai Drive"
    if (r.kind !== "choose") throw new Error();
    expect((await pullRemote(ctx, r.remote)).kind).toBe("downloaded");
    expect((await db.transactions.toArray()).map(t => t.description)).toEqual(["versi A"]);
  });

  it("perangkat berisi data + Drive berisi data (sync pertama) -> pilih; 'timpa Drive' mengganti isi Drive", async () => {
    await addTx("t1", "data A"); await syncNow(ctx);
    await wipeDevice(); await addTx("t2", "data B");
    const r = await syncNow(ctx);
    expect(r).toMatchObject({ kind: "choose", reason: "first" });
    if (r.kind !== "choose") throw new Error();
    expect((await pushLocal(ctx, r.remote, false)).kind).toBe("uploaded");
    await wipeDevice();
    await syncNow(ctx);
    expect((await db.transactions.toArray()).map(t => t.description)).toEqual(["data B"]);
  });

  it("password salah saat unduh: data lokal utuh dan tidak ada state sync yang tersimpan", async () => {
    await addTx("t1", "asli"); await syncNow(ctx);
    await wipeDevice(); await addTx("t2", "lokal B");
    const r = await syncNow(ctx);
    if (r.kind !== "choose") throw new Error();
    await expect(pullRemote({ ...ctx, passphrase: "password-salah-99" }, r.remote)).rejects.toBeInstanceOf(WrongPassphraseError);
    expect((await db.transactions.toArray()).map(t => t.description)).toEqual(["lokal B"]);
    expect(readSyncState()).toBeNull();
  });

  it("file di Drive bukan backup terenkripsi FamFin -> ditolak, data lokal utuh", async () => {
    drive.content = JSON.stringify({ app: "FamFin", version: 1, data: {} }); drive.version = 1;
    await addTx("t1", "lokal");
    const r = await syncNow(ctx);
    if (r.kind !== "choose") throw new Error();
    await expect(pullRemote(ctx, r.remote)).rejects.toBeInstanceOf(DriveError);
    expect(await db.transactions.count()).toBe(1);
  });

  it("Drive berubah di tengah unggah (perangkat lain menulis) -> SyncConflictError, tidak menimpa", async () => {
    await syncNow(ctx);
    await addTx("t1", "perubahan lokal");
    drive.beforeWrite = () => { throw new Error("tidak boleh menulis"); };
    const realFetch = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    let listCalls = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string, i?: RequestInit) => {
      if (u.includes("/files?") && ++listCalls === 2) drive.version++;   // penanda berubah sebelum penjaga membaca
      return realFetch(u, i);
    }));
    await expect(syncNow(ctx)).rejects.toBeInstanceOf(SyncConflictError);
    expect(drive.calls.some(c => c.startsWith("PATCH"))).toBe(false);
  });

  it("password terlalu pendek ditolak sebelum menyentuh jaringan", async () => {
    await expect(syncNow({ ...ctx, passphrase: "pendek" })).rejects.toThrow(/minimal 8/);
    expect(drive.calls).toEqual([]);
  });

  it("hapus salinan Drive: file hilang; sync berikutnya membuat file baru", async () => {
    await syncNow(ctx);
    expect(await deleteRemote("tok")).toBe(true);
    expect(drive.content).toBeNull();
    expect(await deleteRemote("tok")).toBe(false);
    expect((await syncNow(ctx)).kind).toBe("uploaded");
  });
});

describe("sesi dan galat", () => {
  it("token dan password hanya di memori; clearDriveSession dan disconnectLocal membuangnya", () => {
    setToken("abc", 3600); setSessionPassphrase("rahasia-123"); setConnected(true);
    expect(getToken()).toBe("abc");
    expect(JSON.stringify({ ...localStorage })).not.toContain("abc");
    expect(JSON.stringify({ ...localStorage })).not.toContain("rahasia-123");
    expect(getToken(Date.now() + 3600_000)).toBeNull();     // kedaluwarsa
    disconnectLocal();
    expect(getToken()).toBeNull(); expect(getSessionPassphrase()).toBeNull(); expect(isConnected()).toBe(false); expect(readSyncState()).toBeNull();
  });
  it("pesan galat: 401 -> DriveAuthError, 403 menyebut Drive API, jaringan putus -> pesan koneksi", async () => {
    drive.failNext = 401; await expect(syncNow(ctx)).rejects.toBeInstanceOf(DriveAuthError);
    drive.failNext = 403; await expect(syncNow(ctx)).rejects.toThrow(/Drive API/);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(syncNow(ctx)).rejects.toThrow(/koneksi internet/);
    expect(describeSyncError(new WrongPassphraseError())).toMatch(/Password sinkron salah/);
  });
});

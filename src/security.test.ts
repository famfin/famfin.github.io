import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { db, seedDatabase } from "./db";
import { BASE_LOCK_SECONDS, MAX_LOCK_SECONDS, hasPin, lockWaitSeconds, removePin, setPin, validatePinFormat, verifyPin } from "./pinLock";
import { PassphraseRequiredError, WrongPassphraseError, decryptBackup, encryptBackup, isEncryptedBackup, validatePassphrase } from "./backupCrypto";
import { exportBackup, importBackup } from "./backup";

const FAST = 1000; // iterasi rendah supaya tes cepat; produksi memakai nilai tinggi
beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("PIN", () => {
  it("format: tepat 6 angka", () => {
    expect(validatePinFormat("123456")).toBeNull();
    for (const bad of ["12345", "1234567", "abcdef", "12345a", "12 456", "", "１２３４５６"]) expect(validatePinFormat(bad), bad).not.toBeNull();
  });
  it("tanpa PIN: hasPin false, verifikasi -> nopin; PIN rusak di storage dianggap tidak ada", async () => {
    expect(hasPin()).toBe(false);
    expect(await verifyPin("123456")).toEqual({ ok: false, reason: "nopin" });
    localStorage.setItem("family_finance_pin", "{bukan json");
    expect(hasPin()).toBe(false);
    localStorage.setItem("family_finance_pin", JSON.stringify({ v: 1, iterations: 0, salt: "x", hash: "y" }));
    expect(hasPin()).toBe(false);
  });
  it("disimpan sebagai hash+salt (bukan teks asli); salt acak tiap kali", async () => {
    await expect(setPin("12345", FAST)).rejects.toThrow();
    expect(hasPin()).toBe(false);
    await setPin("246810", FAST);
    const a = localStorage.getItem("family_finance_pin")!;
    expect(a).not.toContain("246810");
    await setPin("246810", FAST);
    const b = localStorage.getItem("family_finance_pin")!;
    expect(JSON.parse(a).salt).not.toBe(JSON.parse(b).salt);
    expect(JSON.parse(a).hash).not.toBe(JSON.parse(b).hash);
  });
  it("PIN benar lolos; salah, kosong, bukan angka, dan hash yang diutak-atik ditolak", async () => {
    await setPin("246810", FAST);
    expect(await verifyPin("246810")).toEqual({ ok: true });
    expect((await verifyPin("246811")).ok).toBe(false);
    expect((await verifyPin("")).ok).toBe(false);
    expect((await verifyPin("abcdef")).ok).toBe(false);
    const o = JSON.parse(localStorage.getItem("family_finance_pin")!);
    o.hash = o.hash.replace(/.$/, o.hash.endsWith("A") ? "B" : "A");
    localStorage.setItem("family_finance_pin", JSON.stringify(o));
    expect((await verifyPin("246810")).ok).toBe(false);
  });
  it("jeda: 4 salah gratis, ke-5 kena 30 dtk, PIN benar pun ditolak selama jeda, lalu 60 dtk, plafon 900 dtk", async () => {
    await setPin("246810", FAST);
    let now = 1_000_000;
    for (let i = 1; i <= 4; i++) {
      const r = await verifyPin("000000", now);
      expect(r).toMatchObject({ ok: false, reason: "wrong", attemptsLeft: 5 - i, waitSec: 0 });
    }
    expect(await verifyPin("000000", now)).toMatchObject({ reason: "wrong", waitSec: BASE_LOCK_SECONDS });
    expect(lockWaitSeconds(now)).toBe(BASE_LOCK_SECONDS);
    expect(await verifyPin("246810", now + 10_000)).toMatchObject({ ok: false, reason: "locked", waitSec: 20 }); // benar pun ditolak
    now += BASE_LOCK_SECONDS * 1000 + 1;
    expect(lockWaitSeconds(now)).toBe(0);
    expect(await verifyPin("000000", now)).toMatchObject({ reason: "wrong", waitSec: 60 }); // fails=6
    now += 61_000;
    for (let i = 0; i < 10; i++) { const r = await verifyPin("000000", now); if (r.ok === false && r.reason === "wrong") now += r.waitSec * 1000 + 1; }
    expect(await verifyPin("000000", now)).toMatchObject({ waitSec: MAX_LOCK_SECONDS });
    now += MAX_LOCK_SECONDS * 1000 + 1;
    expect(await verifyPin("246810", now)).toEqual({ ok: true });
    expect(lockWaitSeconds(now)).toBe(0);
    expect(await verifyPin("000000", now)).toMatchObject({ attemptsLeft: 4 }); // hitungan di-reset setelah sukses
  });
  it("removePin menghapus PIN dan hitungan gagal", async () => {
    await setPin("246810", FAST);
    await verifyPin("000000");
    removePin();
    expect(hasPin()).toBe(false);
    expect(localStorage.getItem("family_finance_pin_fail")).toBeNull();
  });
});

describe("enkripsi backup", () => {
  const PLAIN = JSON.stringify({ app: "FamFin", secret: "Rp 12.345.678 gaji" });
  it("round-trip; keluaran tidak memuat teks asli; salt/iv acak", async () => {
    const a = await encryptBackup(PLAIN, "rahasia123", FAST);
    const b = await encryptBackup(PLAIN, "rahasia123", FAST);
    expect(a).not.toContain("12.345.678");
    expect(a).not.toBe(b);
    expect(isEncryptedBackup(a)).toBe(true);
    expect(await decryptBackup(a, "rahasia123")).toBe(PLAIN);
    expect(await decryptBackup(b, "rahasia123")).toBe(PLAIN);
  });
  it("password salah / kosong -> WrongPassphraseError", async () => {
    const a = await encryptBackup(PLAIN, "rahasia123", FAST);
    await expect(decryptBackup(a, "rahasia124")).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(decryptBackup(a, "")).rejects.toBeInstanceOf(WrongPassphraseError);
  });
  it("file diutak-atik ditolak: data, iv, salt, iterasi, format", async () => {
    const env = JSON.parse(await encryptBackup(PLAIN, "rahasia123", FAST));
    const flip = (b64: string) => { const bin = atob(b64); return btoa(String.fromCharCode(bin.charCodeAt(0) ^ 1) + bin.slice(1)); };
    for (const field of ["data", "iv", "salt"] as const) {
      await expect(decryptBackup(JSON.stringify({ ...env, [field]: flip(env[field]) }), "rahasia123"), field).rejects.toBeInstanceOf(WrongPassphraseError);
    }
    await expect(decryptBackup(JSON.stringify({ ...env, iterations: FAST + 1 }), "rahasia123")).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(decryptBackup(JSON.stringify({ ...env, format: 2 }), "rahasia123")).rejects.toThrow(/tidak didukung|rusak/);
  });
  it("amplop cacat ditolak tanpa mencoba derivasi: iterasi di luar batas, base64/panjang salah, tipe salah", async () => {
    const env = JSON.parse(await encryptBackup(PLAIN, "rahasia123", FAST));
    const subtle = vi.spyOn(crypto.subtle, "deriveKey");
    const bad = [
      { iterations: 999 }, { iterations: 2_000_001 }, { iterations: 1.5 }, { iterations: "1000" },
      { salt: "!!!bukan-base64" }, { salt: "AAAA" }, { iv: "AAAA" }, { data: "AAAA" }, { data: 123 }, { kdf: "scrypt" }
    ];
    for (const b of bad) await expect(decryptBackup(JSON.stringify({ ...env, ...b }), "rahasia123"), JSON.stringify(b)).rejects.toThrow();
    expect(subtle).not.toHaveBeenCalled();
  });
  it("password terlalu pendek/panjang ditolak saat enkripsi; isEncryptedBackup membedakan backup biasa", async () => {
    expect(validatePassphrase("1234567")).not.toBeNull();
    expect(validatePassphrase("12345678")).toBeNull();
    expect(validatePassphrase("x".repeat(201))).not.toBeNull();
    await expect(encryptBackup(PLAIN, "pendek", FAST)).rejects.toThrow(/minimal 8/);
    expect(isEncryptedBackup(PLAIN)).toBe(false);
    expect(isEncryptedBackup("bukan json")).toBe(false);
    expect(isEncryptedBackup("null")).toBe(false);
    expect(isEncryptedBackup(JSON.stringify({ encrypted: false }))).toBe(false);
  });
});

describe("export/import terenkripsi", () => {
  let captured: Blob | undefined;
  beforeEach(async () => {
    await db.delete(); await db.open(); await seedDatabase();
    captured = undefined;
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { captured = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("export dengan password menghasilkan file terenkripsi; import butuh password; salah tidak mengubah data; benar memulihkan", async () => {
    await exportBackup("rahasia123", FAST);
    const text = await captured!.text();
    expect(isEncryptedBackup(text)).toBe(true);
    expect(text).not.toContain("Rekening Bank");

    await db.accounts.clear();
    await db.accounts.add({ id: "keep", name: "Dipertahankan", type: "cash", initialBalance: 1, isActive: true, createdAt: new Date() });
    const file = new File([text], "b.json");

    await expect(importBackup(file)).rejects.toBeInstanceOf(PassphraseRequiredError);
    await expect(importBackup(file, "salah12345")).rejects.toBeInstanceOf(WrongPassphraseError);
    expect((await db.accounts.toArray()).map(a => a.id)).toEqual(["keep"]); // data utuh

    await importBackup(file, "rahasia123");
    expect((await db.accounts.toArray()).some(a => a.name === "Rekening Bank")).toBe(true);
    expect(await db.accounts.get("keep")).toBeUndefined();
  });
  it("password pendek: export gagal dan TIDAK ada file yang diunduh", async () => {
    await expect(exportBackup("pendek", FAST)).rejects.toThrow(/minimal 8/);
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
  it("backup biasa tetap bisa di-restore, dengan atau tanpa password yang ikut terkirim", async () => {
    await exportBackup();
    const text = await captured!.text();
    expect(isEncryptedBackup(text)).toBe(false);
    await db.accounts.clear();
    await importBackup(new File([text], "b.json"));
    expect(await db.accounts.count()).toBeGreaterThan(0);
    await db.accounts.clear();
    await importBackup(new File([text], "b.json"), "tidak-dipakai");
    expect(await db.accounts.count()).toBeGreaterThan(0);
  });
  it("amplop terenkripsi yang isinya bukan backup valid ditolak sebelum menyentuh data", async () => {
    const junk = await encryptBackup(JSON.stringify({ hello: "world" }), "rahasia123", FAST);
    const before = await db.accounts.count();
    await expect(importBackup(new File([junk], "j.json"), "rahasia123")).rejects.toThrow();
    expect(await db.accounts.count()).toBe(before);
  });
});

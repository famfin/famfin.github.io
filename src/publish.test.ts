import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const abs = (p: string) => resolve(process.cwd(), p);
const privacy = readFileSync(abs("public/privacy.html"), "utf8");
const text = privacy.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("kebijakan privasi (public/privacy.html)", () => {
  it("memuat fakta yang sesuai perilaku aplikasi", () => {
    expect(privacy).toMatch(/<html lang="id">/);
    expect(text).toMatch(/disimpan di perangkat kamu sendiri/);
    expect(text).toMatch(/tidak mengirim data keuangan kamu ke server/);
    expect(text).toMatch(/IndexedDB/);
    expect(text).toMatch(/localStorage/);
    expect(text).toMatch(/tidak terenkripsi/);                     // backup & data di perangkat
    expect(text).toMatch(/log akses/);                             // pengakuan jujur soal hosting
    expect(text).toMatch(/tidak memakai analitik, iklan, atau pelacak|Tidak ada analitik, iklan/);
    expect(text).toMatch(/tidak dapat dipulihkan/);                // konsekuensi menghapus data
    expect(privacy).toMatch(/href="\.\/"/);                       // tautan kembali ke aplikasi
  });
  it("mandiri: tanpa skrip, tanpa URL eksternal, tanpa sumber daya pihak ketiga", () => {
    expect(privacy).not.toMatch(/<script/i);
    expect((privacy.match(/https?:\/\/[^\s"')]+/g) ?? [])).toEqual([]);
  });
  it("penanda yang belum diisi hanya dari daftar yang diharapkan", () => {
    const markers = [...privacy.matchAll(/\[ISI-DULU: ([^\]]+)\]/g)].map(m => m[1]).sort();
    for (const m of markers) expect(["email kontak", "nama pengelola", "nama penyedia hosting", "tanggal berlaku"]).toContain(m);
  });
});

describe("gerbang publish (scripts/check-publish.mjs)", () => {
  // Bangun salinan proyek minimal di folder sementara supaya hasilnya tidak bergantung pada isi repo yang sebenarnya.
  function fixture(privacyHtml: string) {
    const dir = mkdtempSync(join(tmpdir(), "famfin-gate-"));
    for (const d of ["scripts", "public/icons"]) mkdirSync(join(dir, d), { recursive: true });
    cpSync(abs("scripts/check-publish.mjs"), join(dir, "scripts/check-publish.mjs"));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", license: "UNLICENSED", dependencies: { react: "1" } }));
    writeFileSync(join(dir, "index.html"), '<title>FamFin</title><meta name="description" content="x" />');
    writeFileSync(join(dir, "public/privacy.html"), privacyHtml);
    writeFileSync(join(dir, "public/THIRD_PARTY_NOTICES.txt"), "react@18.3.1 MIT");
    writeFileSync(join(dir, "public/icon.svg"), "<svg/>");
    for (const [f, size] of [["icon-192", 192], ["icon-512", 512], ["maskable-512", 512], ["apple-touch-icon", 180]] as const) {
      const png = Buffer.alloc(24); png.writeUInt32BE(size, 16); png.writeUInt32BE(size, 20);
      writeFileSync(join(dir, `public/icons/${f}.png`), png);
    }
    return dir;
  }
  const run = (dir: string) => spawnSync(process.execPath, [join(dir, "scripts/check-publish.mjs")], { encoding: "utf8" });

  it("GAGAL (exit 1) selama masih ada penanda ISI-DULU, dan menyebutkan apa yang belum diisi", () => {
    const dir = fixture("<p>Kontak: [ISI-DULU: email kontak]</p>");
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/✗ Kebijakan privasi sudah diisi.*email kontak/);
    rmSync(dir, { recursive: true, force: true });
  });
  it("LOLOS (exit 0) setelah semua penanda diisi; sisanya hanya catatan manual", () => {
    const dir = fixture("<p>Kontak: halo@contoh.id</p>");
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Semua pengecekan otomatis lolos/);
    expect(r.stdout).toMatch(/! Nama FamFin/);
    rmSync(dir, { recursive: true, force: true });
  });
  it("GAGAL kalau ikon salah ukuran atau lisensi dependency belum tercatat", () => {
    const dir = fixture("<p>ok</p>");
    const bad = Buffer.alloc(24); bad.writeUInt32BE(100, 16); bad.writeUInt32BE(100, 20);
    writeFileSync(join(dir, "public/icons/icon-512.png"), bad);
    writeFileSync(join(dir, "public/THIRD_PARTY_NOTICES.txt"), "kosong");
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/✗ Ikon public\/icons\/icon-512\.png/);
    expect(r.stdout).toMatch(/✗ Pemberitahuan lisensi mutakhir.*react/);
    rmSync(dir, { recursive: true, force: true });
  });
});

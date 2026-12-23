import { describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { APP_NAME, TAGLINE } from "./brand";
import { parseBackup } from "./backupSchema";
import { exportBackup } from "./backup";
import { db } from "./db";

// vitest selalu dijalankan dari root proyek; URL modul tidak andal di lingkungan jsdom.
const abs = (p: string) => resolve(process.cwd(), p);
const read = (p: string) => readFileSync(abs(p), "utf8");
const pkg = JSON.parse(read("package.json"));

describe("branding FamFin", () => {
  it("nama dan tagline persis sesuai permintaan", () => {
    expect(APP_NAME).toBe("FamFin");
    expect(TAGLINE).toBe("FamFin — catatan keuangan keluarga yang simpel, privat, dan gratis. Semua data tersimpan di perangkat kamu sendiri. Tanpa daftar akun, bisa dipakai offline setelah pemuatan pertama.");
  });
  it("index.html: judul FamFin + deskripsi memakai tagline; tidak ada nama lama", () => {
    const html = read("index.html");
    expect(html).toMatch(/<title>FamFin/);
    expect(html).toContain(TAGLINE);
    expect(html).not.toMatch(/Family Finance/);
  });
  it("package.json dan manifest memakai nama FamFin", () => {
    expect(pkg.name).toBe("famfin");
    const cfg = read("vite.config.ts");
    expect(cfg).toContain('name: "FamFin"');
    expect(cfg).toContain('short_name: "FamFin"');
    expect(cfg).not.toMatch(/Family Finance/);
  });
});

describe("kompatibilitas backup setelah ganti nama", () => {
  const iso = new Date(2026, 10, 20).toISOString();
  const doc = (app: string) => JSON.stringify({
    app, version: 1,
    data: { accounts: [{ id: "a", name: "A", type: "bank", initialBalance: 0, isActive: true, createdAt: iso }], categories: [], transactions: [] }
  });
  it("menerima id baru 'FamFin' dan id lama 'Family Finance'; menolak yang lain", () => {
    expect(parseBackup(doc("FamFin")).accounts).toHaveLength(1);
    expect(parseBackup(doc("Family Finance")).accounts).toHaveLength(1);
    expect(() => parseBackup(doc("AplikasiLain"))).toThrow(/tidak dikenali/);
  });
  it("export menulis id 'FamFin' dan nama file famfin-backup-*", async () => {
    await db.delete(); await db.open();
    let blob: Blob | undefined; let filename = "";
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => { blob = b as Blob; return "blob:t"; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { filename = this.download; });
    await exportBackup();
    expect(JSON.parse(await blob!.text()).app).toBe("FamFin");
    expect(filename).toMatch(/^famfin-backup-\d{4}-\d{2}-\d{2}\.json$/);
    vi.restoreAllMocks();
  });
  it("identifier internal (nama database) tidak berubah agar data pengguna lama tidak 'hilang'", () => {
    expect(db.name).toBe("family_finance_db");
  });
});

describe("kesiapan publish", () => {
  it("tidak ada request/font pihak ketiga di CSS dan HTML (privat + offline)", () => {
    for (const f of ["src/styles.css", "index.html"]) {
      const urls = (read(f).match(/https?:\/\/[^\s"')]+/g) ?? []).filter(u => !/w3\.org|schema\.org/.test(u)); // keduanya hanya penanda namespace (SVG / JSON-LD), bukan request jaringan
      expect(urls, f).toEqual([]);
    }
  });
  it("THIRD_PARTY_NOTICES.txt ada dan memuat semua dependency runtime + lisensi font/Apache", () => {
    expect(existsSync(abs("public/THIRD_PARTY_NOTICES.txt"))).toBe(true);
    const notices = read("public/THIRD_PARTY_NOTICES.txt");
    const buildTools = new Set(["vite", "@vitejs/plugin-react"]);
    for (const dep of Object.keys(pkg.dependencies)) {
      if (buildTools.has(dep)) continue;
      expect(notices, `${dep} hilang dari THIRD_PARTY_NOTICES.txt — jalankan: npm run notices`).toContain(`${dep}@`);
    }
    expect(notices).toMatch(/SIL OPEN FONT LICENSE/i);
    expect(notices).toMatch(/Apache License/);
  });
  it("ikon: SVG asli dan semua PNG manifest ada", () => {
    for (const f of ["public/icon.svg", "public/icons/icon-192.png", "public/icons/icon-512.png", "public/icons/maskable-512.png", "public/icons/apple-touch-icon.png"]) {
      expect(existsSync(abs(f)), f).toBe(true);
    }
    expect(read("public/icon.svg")).toMatch(/Ikon asli FamFin/);
  });
});

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Tes penjaga: aturan CSS khusus HP hasil audit tidak boleh terhapus diam-diam (jsdom tidak menghitung layout).
const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
// Satu query bisa muncul di beberapa blok; gabungkan semuanya.
const media = (query: string) => {
  const marker = `@media(${query}){`;
  const blocks: string[] = [];
  for (let start = css.indexOf(marker); start !== -1; start = css.indexOf(marker, start + 1)) {
    let depth = 0;
    for (let i = css.indexOf("{", start); i < css.length; i++) {
      if (css[i] === "{") depth++;
      if (css[i] === "}" && --depth === 0) { blocks.push(css.slice(start, i + 1)); break; }
    }
  }
  expect(blocks.length, `blok @media(${query}) hilang`).toBeGreaterThan(0);
  return blocks.join("\n");
};

describe("kesiapan tampilan HP (aturan CSS penjaga)", () => {
  it("viewport meta ada", () => {
    expect(html).toMatch(/<meta name="viewport" content="width=device-width, initial-scale=1/);
  });
  it("input berfont 16px di layar kecil (mencegah zoom otomatis iOS)", () => {
    expect(media("max-width:720px")).toMatch(/\.field input,\.field select\{font-size:16px\}/);
  });
  it("target sentuh >= 40px di layar sentuh untuk tombol ikon dan tombol kecil", () => {
    const touch = media("pointer:coarse");
    expect(touch).toMatch(/\.icon-button\{[^}]*min-width:40px;min-height:40px/);
    expect(touch).toMatch(/\.primary-button\.small,\.secondary-button\.small\{min-height:40px\}/);
  });
  it("sidebar bisa di-scroll, modal memakai dvh, tabel punya scroll horizontal", () => {
    expect(css).toMatch(/\.sidebar\{overflow-y:auto/);
    expect(css).toMatch(/\.modal\{max-height:92vh;max-height:92dvh/);
    expect(css).toMatch(/\.table-wrap\{overflow-x:auto\}/);
  });
  it("kartu ringkasan tidak meluap di layar 320px", () => {
    expect(media("max-width:390px")).toMatch(/\.summary-card strong\{[^}]*overflow-wrap:anywhere/);
  });
  it("menu HP: latar gelap berupa elemen sendiri (bukan box-shadow raksasa), menu tertutup disembunyikan", () => {
    const m = media("max-width:720px");
    expect(m).toMatch(/\.sidebar-scrim\{[^}]*opacity:0/);
    expect(m).toMatch(/\.sidebar\{[^}]*visibility:hidden/);
    expect(m).not.toMatch(/100vmax/);
  });
  it("hover tidak nyangkut di layar sentuh", () => {
    expect(css).toMatch(/@media\(hover:hover\)\{\.account-card:hover/);
  });
});

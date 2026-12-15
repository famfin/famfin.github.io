import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const abs = (p: string) => resolve(process.cwd(), p);
const html = readFileSync(abs("index.html"), "utf8");
const count = (re: RegExp) => (html.match(re) ?? []).length;

describe("SEO index.html", () => {
  it("tepat satu title dan satu meta description (duplikat bikin sinyal ambigu)", () => {
    expect(count(/<title>/g)).toBe(1);
    expect(count(/<meta name="description"/g)).toBe(1);
    const title = html.match(/<title>(.*?)<\/title>/)![1].replace(/&amp;/g, "&");
    expect(title).toMatch(/^FamFin/);
    expect(title.length).toBeLessThanOrEqual(60);
  });
  it("canonical dan Open Graph/Twitter lengkap, memakai token __SITE_URL__ (bukan URL hardcode)", () => {
    expect(html).toMatch(/<link rel="canonical" href="__SITE_URL__\/" \/>/);
    for (const p of ["og:type", "og:title", "og:description", "og:url", "og:image", "og:locale", "og:site_name"]) {
      expect(html, p).toContain(`property="${p}"`);
    }
    for (const n of ["twitter:card", "twitter:title", "twitter:description", "twitter:image"]) expect(html, n).toContain(`name="${n}"`);
    expect(html).toContain("__SITE_URL__/og-image.png");
  });
  it("JSON-LD valid dan jujur (gratis, tanpa rating karangan)", () => {
    const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1].split("__SITE_URL__").join("https://contoh.test");
    const ld = JSON.parse(raw);
    expect(ld["@type"]).toBe("SoftwareApplication");
    expect(ld.name).toBe("FamFin");
    expect(ld.offers.price).toBe("0");
    expect(ld.inLanguage).toBe("id");
    expect(ld.aggregateRating).toBeUndefined();
    expect(ld.review).toBeUndefined();
  });
  it("konten cadangan statis: satu H1, tautan relatif, ada di luar #root", () => {
    const fb = html.match(/<section id="seo-fallback">([\s\S]*?)<\/section>/)![1];
    expect((fb.match(/<h1>/g) ?? []).length).toBe(1);
    expect(fb).toContain('href="./privacy.html"');
    expect(html).toMatch(/<div id="root"><\/div>\s*<section id="seo-fallback">/);
    expect(html).toContain("#root:not(:empty) + #seo-fallback");
  });
  it("gambar OG ada dan berukuran 1200x630", () => {
    expect(existsSync(abs("public/og-image.png"))).toBe(true);
    const b = readFileSync(abs("public/og-image.png"));
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([1200, 630]);
  });
});

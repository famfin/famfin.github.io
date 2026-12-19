import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const abs = (p: string) => resolve(process.cwd(), p);
const listing = JSON.parse(readFileSync(abs("store/listing-id.json"), "utf8")) as Record<string, string>;
const privacy = readFileSync(abs("public/privacy.html"), "utf8");

/** Lebar x tinggi dari header IHDR PNG (byte 16-23), tanpa dependensi tambahan. */
function pngSize(path: string): { w: number; h: number; colorType: number } {
  const b = readFileSync(abs(path));
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25] };
}

describe("paket Play Store (store/)", () => {
  it("teks listing memenuhi batas karakter Play Console", () => {
    expect(listing.title.length).toBeLessThanOrEqual(30);
    expect(listing.shortDescription.length).toBeLessThanOrEqual(80);
    expect(listing.fullDescription.length).toBeLessThanOrEqual(4000);
    expect(listing.whatsNew.length).toBeLessThanOrEqual(500);
    expect(listing.title.length).toBeGreaterThan(0);
  });

  it("klaim listing tidak melampaui kenyataan aplikasi", () => {
    const all = Object.values(listing).join("\n");
    expect(all).not.toMatch(/sinkron(isasi)? (otomatis|cloud|real.?time)|cloud|server kami|#1|terbaik|paling/i);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u); // tanpa emoji (kebijakan metadata Play)
    expect(listing.fullDescription).toMatch(/tanpa iklan/i);
    expect(listing.fullDescription).toMatch(/offline/i);
    expect(listing.fullDescription).not.toMatch(/donasi|traktir|qris/i); // donasi disembunyikan di Android
  });

  it("kontak dan URL kebijakan privasi konsisten dengan public/privacy.html", () => {
    expect(listing.privacyPolicyUrl).toMatch(/^https:\/\/.+\/privacy\.html$/);
    expect(privacy).toContain(listing.contactEmail);
    expect(privacy).toMatch(/Aplikasi Android \(Google Play\)/);
  });

  it("ikon 512x512 dan feature graphic 1024x500 (tanpa alpha) ada dan berukuran tepat", () => {
    const icon = pngSize("store/graphics/icon-512.png");
    expect([icon.w, icon.h]).toEqual([512, 512]);
    const fg = pngSize("store/graphics/feature-graphic-1024x500.png");
    expect([fg.w, fg.h]).toEqual([1024, 500]);
    expect(fg.colorType).toBe(2); // 2 = truecolor RGB tanpa alpha
  });
});

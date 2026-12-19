// Membuat aset grafis Play Store dari public/icon.svg: `npm run store:assets` -> store/graphics/.
// Hasilnya (PNG) ikut di-commit supaya tidak bergantung pada font mesin yang menjalankan skrip ini.
// Screenshot TIDAK dibuat di sini: harus diambil dari aplikasi yang berjalan (lihat store/PLAY_STORE.md).
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const p = rel => resolve(root, rel);
const { default: sharp } = await import("sharp");
mkdirSync(p("store/graphics"), { recursive: true });

const iconSvg = readFileSync(p("public/icon.svg"), "utf8");
// Play menerapkan maskernya sendiri: ikon harus persegi penuh, bukan sudut membulat.
const squareIcon = iconSvg.replace(/rx="\d+"/, 'rx="0"');

await sharp(Buffer.from(squareIcon)).resize(512, 512).png().toFile(p("store/graphics/icon-512.png"));

// Feature graphic 1024x500, tanpa alpha (syarat Play Console).
const house = `<path d="M256 88 L444 252 Q452 260 444 268 L420 268 V408 Q420 424 404 424 H108 Q92 424 92 408 V268 H68 Q60 260 68 252 Z" fill="#ffffff"/>
    <circle cx="256" cy="316" r="66" fill="#0f766e"/>
    <circle cx="256" cy="316" r="46" fill="none" stroke="#ffffff" stroke-width="10"/>
    <rect x="249" y="292" width="14" height="48" rx="7" fill="#ffffff"/>`;
const font = `font-family="DM Sans, DejaVu Sans, Arial, sans-serif"`;
const feature = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#0f766e"/><stop offset="1" stop-color="#0b4f4a"/>
    </linearGradient>
  </defs>
  <rect width="1024" height="500" fill="url(#bg)"/>
  <circle cx="930" cy="60" r="220" fill="#ffffff" fill-opacity="0.05"/>
  <circle cx="70" cy="470" r="160" fill="#ffffff" fill-opacity="0.05"/>
  <g transform="translate(70 90) scale(0.64)">
    <rect width="512" height="512" rx="112" fill="#ffffff" fill-opacity="0.14"/>
    <g transform="translate(256 262) scale(0.84) translate(-256 -256)">${house}</g>
  </g>
  <text x="440" y="215" ${font} font-size="104" font-weight="700" fill="#ffffff">FamFin</text>
  <text x="444" y="278" ${font} font-size="40" font-weight="500" fill="#ccfbf1">Catatan keuangan keluarga</text>
  <text x="444" y="350" ${font} font-size="29" fill="#ffffff" fill-opacity="0.88">Gratis · Tanpa akun · Tanpa iklan</text>
  <text x="444" y="392" ${font} font-size="29" fill="#ffffff" fill-opacity="0.88">Offline, data tersimpan di HP kamu</text>
</svg>`;
await sharp(Buffer.from(feature)).resize(1024, 500).flatten({ background: "#0f766e" }).removeAlpha().png().toFile(p("store/graphics/feature-graphic-1024x500.png"));
console.log("Aset Play Store dibuat di store/graphics/");

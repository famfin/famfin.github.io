// Gerbang sebelum publish: gagal (exit 1) kalau masih ada yang belum siap. Jalankan: npm run check:publish
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const p = f => join(root, f);
const read = f => readFileSync(p(f), "utf8");
const pkg = JSON.parse(read("package.json"));

const results = [];
const check = (name, ok, detail = "") => results.push({ level: ok ? "ok" : "fail", name, detail });
const warn = (name, detail) => results.push({ level: "warn", name, detail });

// 1. Kebijakan privasi: tidak boleh ada penanda ISI-DULU yang tersisa
if (!existsSync(p("public/privacy.html"))) check("Kebijakan privasi ada", false, "public/privacy.html tidak ditemukan");
else {
  const left = [...read("public/privacy.html").matchAll(/\[ISI-DULU: ([^\]]+)\]/g)].map(m => m[1]);
  check("Kebijakan privasi sudah diisi", left.length === 0, left.length ? `masih ada ${left.length} penanda: ${left.join("; ")}` : "");
}

// 2. Pemberitahuan lisensi mencakup semua dependency runtime
if (!existsSync(p("public/THIRD_PARTY_NOTICES.txt"))) check("Pemberitahuan lisensi ada", false, "jalankan: npm run notices");
else {
  const notices = read("public/THIRD_PARTY_NOTICES.txt");
  const missing = Object.keys(pkg.dependencies ?? {}).filter(d => !["vite", "@vitejs/plugin-react"].includes(d) && !notices.includes(`${d}@`));
  check("Pemberitahuan lisensi mutakhir", missing.length === 0, missing.length ? `belum memuat: ${missing.join(", ")} (jalankan: npm run notices)` : "");
}

// 3. Ikon ada dan berukuran benar (baca header PNG)
const pngSize = f => { const b = readFileSync(p(f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
for (const [f, size] of [["public/icons/icon-192.png", 192], ["public/icons/icon-512.png", 512], ["public/icons/maskable-512.png", 512], ["public/icons/apple-touch-icon.png", 180]]) {
  if (!existsSync(p(f))) { check(`Ikon ${f}`, false, "tidak ada"); continue; }
  const [w, h] = pngSize(f);
  check(`Ikon ${f} ${size}x${size}`, w === size && h === size, `ukuran sebenarnya ${w}x${h}`);
}
check("Ikon SVG ada", existsSync(p("public/icon.svg")));

// 4. index.html
const html = read("index.html");
check("index.html tanpa localhost / nama lama", !/localhost|Family Finance/.test(html));
check("index.html punya deskripsi", /<meta name="description"/.test(html));
check("index.html: tepat satu meta description", (html.match(/<meta name="description"/g) ?? []).length === 1);

// 5. Hasil build (kalau sudah ada)
if (existsSync(p("dist"))) {
  const need = ["sw.js", "manifest.webmanifest", "index.html", "privacy.html", "THIRD_PARTY_NOTICES.txt", "robots.txt", "sitemap.xml", "og-image.png"];
  const absent = need.filter(f => !existsSync(p(`dist/${f}`)));
  check("dist/ lengkap", absent.length === 0, absent.length ? `hilang: ${absent.join(", ")} (jalankan: npm run build)` : "");
  if (existsSync(p("dist/sw.js"))) {
    const sw = read("dist/sw.js");
    check("privacy.html & lisensi ikut precache (bisa dibuka offline)", sw.includes("privacy.html") && sw.includes("THIRD_PARTY_NOTICES.txt"));
  }
  if (existsSync(p("dist/index.html"))) {
    const built = read("dist/index.html");
    check("dist/index.html: canonical dan OG sudah berisi URL asli (bukan token)", !built.includes("__SITE_URL__") && /<link rel="canonical" href="https?:\/\/[^"]+"/.test(built));
  }
  const css = existsSync(p("dist/assets")) ? readdirSync(p("dist/assets")).filter(f => f.endsWith(".css")).map(f => read(`dist/assets/${f}`)).join("") : "";
  check("dist tanpa Google Fonts", !/googleapis|gstatic/.test(css + (existsSync(p("dist/index.html")) ? read("dist/index.html") : "")));
} else warn("dist/ belum ada", "jalankan npm run build lalu ulangi pengecekan ini");

// 6. Hal yang tidak bisa diputuskan skrip
if (pkg.license === "UNLICENSED") warn("Lisensi kode", 'package.json "UNLICENSED": kode belum dilisensikan terbuka (wajar untuk aplikasi tertutup)');
warn("Nama FamFin", "skrip tidak bisa memeriksa merek dagang; cek manual (PDKI, Play Store/App Store, domain)");
warn("Uji perangkat nyata", "skrip tidak menguji install PWA/offline/tampilan HP; uji manual di perangkat sungguhan");

const icon = { ok: "✓", fail: "✗", warn: "!" };
for (const r of results) console.log(`${icon[r.level]} ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
const failed = results.filter(r => r.level === "fail");
console.log(`\n${failed.length ? `GAGAL: ${failed.length} hal belum siap.` : "Semua pengecekan otomatis lolos."} (${results.filter(r => r.level === "warn").length} catatan manual)`);
process.exit(failed.length ? 1 : 0);

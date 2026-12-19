// Menghasilkan public/THIRD_PARTY_NOTICES.txt dari paket yang benar-benar terpasang di node_modules.
// Jalankan ulang (npm run notices) setiap kali dependency berubah, sebelum build rilis.
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const nm = join(root, "node_modules");

// Kode paket-paket ini ikut terkirim ke browser pengguna (bundle JS, font, atau service worker).
const SHIPPED = [
  "react", "react-dom", "@capacitor/core", "@capacitor/app", "@capacitor/filesystem", "@capacitor/local-notifications", "@capacitor/share", "dexie", "zod", "lucide-react", "date-fns",
  "@fontsource/dm-sans", "@fontsource/plus-jakarta-sans",
  "workbox-core", "workbox-precaching", "workbox-routing", "workbox-strategies",
  "vite" // helper kecil (modulepreload polyfill) disisipkan Vite ke bundle
];

// Alat build: hanya potongan kecil kodenya yang terkirim, jadi dependency-nya (esbuild, rollup, dst.) tidak ditelusuri.
const LEAF = new Set(["vite"]);

const read = p => JSON.parse(readFileSync(p, "utf8"));
const seen = new Map();

function collect(name) {
  if (seen.has(name)) return;
  const dir = join(nm, name);
  if (!existsSync(join(dir, "package.json"))) throw new Error(`Paket "${name}" tidak terpasang. Jalankan npm install dulu.`);
  const pkg = read(join(dir, "package.json"));
  const licenseFile = readdirSync(dir).find(f => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(f));
  let text = licenseFile ? readFileSync(join(dir, licenseFile), "utf8").trim() : "";
  // LICENSE.md Vite memuat lisensi puluhan dependency build yang tidak terkirim; ambil bagian "core" saja.
  if (name === "vite") text = text.split(/^# Licenses of bundled dependencies/m)[0].trim();
  const lic = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "TIDAK DIKETAHUI";
  const url = (typeof pkg.repository === "string" ? pkg.repository : pkg.repository?.url ?? pkg.homepage ?? "").replace(/^git\+/, "").replace(/\.git$/, "");
  seen.set(name, { name, version: pkg.version, license: lic, url, text });
  if (!LEAF.has(name)) for (const dep of Object.keys(pkg.dependencies ?? {})) collect(dep);
}
SHIPPED.forEach(collect);

const pkgs = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const groups = new Map();
for (const p of pkgs) {
  const key = createHash("sha1").update(p.text.replace(/\s+/g, " ")).digest("hex");
  if (!groups.has(key)) groups.set(key, { text: p.text, names: [] });
  groups.get(key).names.push(`${p.name}@${p.version}`);
}

const missing = pkgs.filter(p => !p.text);
const out = [];
out.push("FamFin — Pemberitahuan Lisensi Pihak Ketiga");
out.push("==========================================");
out.push("FamFin memakai perangkat lunak dan font open source berikut. Terima kasih kepada para penulisnya.");
out.push("Berkas ini dihasilkan otomatis oleh scripts/generate-notices.mjs.\n");
out.push("DAFTAR PAKET");
out.push("------------");
for (const p of pkgs) out.push(`- ${p.name}@${p.version} — ${p.license}${p.url ? ` — ${p.url}` : ""}`);
out.push("\nTEKS LISENSI");
out.push("------------");
for (const g of groups.values()) {
  out.push(`\n### Berlaku untuk: ${g.names.join(", ")}\n`);
  out.push(g.text || "(Berkas lisensi tidak ditemukan di paket ini; lihat pengenal SPDX pada daftar di atas.)");
}
writeFileSync(join(root, "public/THIRD_PARTY_NOTICES.txt"), out.join("\n") + "\n");

console.log(`Paket: ${pkgs.length}, kelompok teks lisensi: ${groups.size}`);
console.log("Lisensi:", [...new Set(pkgs.map(p => p.license))].join(", "));
if (missing.length) console.warn("PERINGATAN, tanpa berkas lisensi:", missing.map(p => p.name).join(", "));

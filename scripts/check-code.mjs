// Pemeriksaan kualitas kode statis tanpa dependensi tambahan: npm run check:code
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const srcDir = join(root, "src");

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const issues = [];
for (const file of walk(srcDir)) {
  const rel = file.slice(root.length);
  const raw = readFileSync(file, "utf8");
  const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  if (/\b(?:window\.)?(?:confirm|alert|prompt)\s*\(/.test(codeOnly)) {
    issues.push(`${rel}: masih memakai dialog bawaan browser (confirm/alert/prompt); gunakan ConfirmDialog/ModalForm`);
  }
  if (/\bconsole\.log\s*\(/.test(codeOnly)) {
    issues.push(`${rel}: ditemukan console.log() yang tertinggal`);
  }
}

if (issues.length > 0) {
  console.error("Pemeriksaan kode menemukan masalah:\n" + issues.map(i => `- ${i}`).join("\n"));
  process.exit(1);
}
console.log("Pemeriksaan kode statis lolos (0 masalah).");

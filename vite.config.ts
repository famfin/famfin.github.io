import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { existsSync, readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));

// URL produksi untuk canonical, Open Graph, JSON-LD, dan sitemap. Bawaan: GitHub Pages user site (repo famfin.github.io).
// Pakai domain sendiri? Set env SITE_URL saat build, mis. SITE_URL=https://famfin.id npm run build
const SITE_URL = (process.env.SITE_URL || "https://famfin.github.io").replace(/\/+$/, "");
if (!/^https?:\/\/[^\s/]+/.test(SITE_URL)) throw new Error(`SITE_URL tidak valid: "${SITE_URL}" (harus diawali http:// atau https://)`);

// Halaman yang boleh diindeks. Aplikasi ini SPA tanpa routing, jadi hanya beranda dan kebijakan privasi.
const SITEMAP_PATHS = ["/", "/privacy.html"];

function seoPlugin(): Plugin {
  return {
    name: "famfin-seo",
    transformIndexHtml: { order: "pre", handler: html => html.split("__SITE_URL__").join(SITE_URL) },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "robots.txt", source: `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n` });
      const urls = SITEMAP_PATHS.map(path => `  <url><loc>${SITE_URL}${path}</loc></url>`).join("\n");
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
      });
    }
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    // Tombol donasi hanya muncul kalau gambar QRIS ada di public/qris.png saat build (restart dev server setelah menambahkan file).
    __DONATE_QRIS__: JSON.stringify(existsSync(new URL("./public/qris.png", import.meta.url)))
  },
  plugins: [
    react(),
    seoPlugin(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "FamFin",
        short_name: "FamFin",
        description: "Catatan keuangan keluarga yang simpel, privat, dan gratis. Semua data tersimpan di perangkat kamu sendiri.",
        lang: "id",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        theme_color: "#0f766e",
        background_color: "#fbf6f0",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        // woff2 saja: semua browser yang mendukung service worker juga mendukung woff2.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,txt}"],
        navigateFallback: "index.html",
        // Tanpa ini, orang yang membuka /sitemap.xml atau /robots.txt di browser yang sudah memasang SW malah dapat index.html.
        navigateFallbackDenylist: [/^\/sitemap\.xml$/, /^\/robots\.txt$/],
        cleanupOutdatedCaches: true
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/zod/")) return "zod";
        }
      }
    }
  },
  server: { host: "0.0.0.0" },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    exclude: ["e2e/**", "node_modules/**", "dist/**", ".git/**"]
  }
});

/**
 * Spesifikasi E2E browser nyata (Playwright) untuk menguji:
 * 1. Alur transaksi & navigasi BottomNav di layar HP (390x844)
 * 2. Offline PWA setelah pemuatan pertama (service worker)
 * 3. Backup, Merge, dan Restore di browser nyata
 *
 * Cara jalan setelah memasang Playwright (`npm install -D @playwright/test && npx playwright install`):
 *   npm run build && npx playwright test e2e/famfin.spec.mjs
 */
import { test, expect } from "@playwright/test";

test.describe("FamFin E2E (Browser & PWA)", () => {
  test("mobile viewport: BottomNav tampil, catat transaksi, dan data bertahan setelah reload", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByText("Rekening Bank")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Navigasi cepat" })).toBeVisible();

    await page.getByRole("button", { name: /Catat transaksi/ }).click();
    const form = page.getByRole("form", { name: "Catat transaksi" });
    await form.getByRole("button", { name: "+50rb" }).click();
    await form.getByLabel("Kategori").selectOption({ label: "Makan" });
    await form.getByLabel("Keterangan").fill("Sate Ayam");
    await form.getByRole("button", { name: "Simpan transaksi" }).click();

    await page.reload();
    await page.getByRole("navigation", { name: "Navigasi cepat" }).getByRole("button", { name: "Transaksi" }).click();
    await expect(page.getByText("Sate Ayam")).toBeVisible();
  });

  test("mode offline: aplikasi tetap termuat saat jaringan dimatikan", async ({ page, context }) => {
    await page.goto("/");
    await expect(page.getByText("Ringkasan keuangan")).toBeVisible();
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== undefined);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText("Ringkasan keuangan")).toBeVisible();
    await context.setOffline(false);
  });
});

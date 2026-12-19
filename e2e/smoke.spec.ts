import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

test("memuat aplikasi dan mengunduh backup", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.getByText("Rekening Bank")).toBeVisible();
  await page.getByRole("button", { name: "Backup & Restore" }).click();
  await expect(page.getByRole("button", { name: /Download backup/ })).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Download backup/ }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^famfin-backup-.*\.json$/);

  const path = await download.path();
  expect(path).not.toBeNull();
  const backup = JSON.parse(readFileSync(path!, "utf8"));
  expect(backup.app).toBe("FamFin");
  expect(pageErrors).toEqual([]);
});

test("aplikasi tetap terbuka saat offline setelah service worker aktif", async ({ page, context }) => {
  await page.goto("/");
  await expect(page.getByText("Rekening Bank")).toBeVisible();
  await page.waitForFunction(() => navigator.serviceWorker?.ready);

  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker?.controller);
  await expect(page.getByText("Rekening Bank")).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Rekening Bank")).toBeVisible();
});

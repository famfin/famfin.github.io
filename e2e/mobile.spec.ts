import { expect, test } from "@playwright/test";

test("layout 320px, menu, dan form rekening tetap usable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await expect(page.getByText("Rekening Bank")).toBeVisible();

  const hasHorizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(hasHorizontalOverflow).toBe(false);

  await page.getByRole("button", { name: "Buka menu" }).click();
  await page.getByRole("button", { name: "Rekening", exact: true }).click();
  await page.getByRole("button", { name: "Tambah rekening" }).click();

  await expect(page.getByRole("form", { name: "Tambah rekening" })).toBeVisible();
  await expect(page.getByLabel("Nama rekening")).toBeVisible();
  await expect(page.getByRole("button", { name: "Tambah rekening" }).last()).toBeVisible();

  const modalFitsViewport = await page.evaluate(() => {
    const modal = document.querySelector<HTMLElement>(".modal");
    if (!modal) return false;
    const rect = modal.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= window.innerWidth;
  });
  expect(modalFitsViewport).toBe(true);
});

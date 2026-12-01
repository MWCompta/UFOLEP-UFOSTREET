import { expect, test } from "@playwright/test";

test("/demande-acces n'a pas de défilement horizontal sur mobile", async ({ page }) => {
  await page.goto("/demande-acces");
  await expect(page.getByRole("heading", { name: "Demande d'accès" })).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  expect(fits).toBe(true);
});

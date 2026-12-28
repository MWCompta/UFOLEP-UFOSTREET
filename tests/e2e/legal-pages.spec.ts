import { expect, test } from "@playwright/test";

const PAGES = [
  { path: "/mentions-legales", title: "Mentions légales", expected: "49 rue Isabey" },
  { path: "/donnees-personnelles", title: "Données personnelles", expected: "Responsable de traitement" },
] as const;

for (const { path, title, expected } of PAGES) {
  test(`${path} répond sans connexion`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await expect(page.getByRole("main")).toContainText(expected);
  });
}

test("le bas de page et la demande d'accès mènent aux pages légales", async ({ page }) => {
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  await footer.getByRole("link", { name: "Mentions légales" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mentions légales" })).toBeVisible();
  await footer.getByRole("link", { name: "Données personnelles" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Données personnelles" })).toBeVisible();

  await page.goto("/demande-acces");
  await expect(page.getByRole("main").getByRole("link", { name: /Données personnelles/ })).toHaveAttribute(
    "href",
    "/donnees-personnelles",
  );
});

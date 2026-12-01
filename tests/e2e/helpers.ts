import type { Page } from "@playwright/test";

export const PASSWORD = process.env.E2E_PASSWORD ?? "Test-ufolep-2026!";

export async function login(page: Page, email: string) {
  await page.goto("/connexion");
  await page.getByLabel("Adresse e-mail").first().fill(email);
  await page.getByLabel("Mot de passe").fill(PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/(espace|admin)/);
}

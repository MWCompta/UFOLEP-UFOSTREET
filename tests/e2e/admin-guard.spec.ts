import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test("un utilisateur non architecte obtient une 404 sur /admin/demandes", async ({ page }) => {
  await login(page, "demandeur@test.local");
  await page.goto("/admin/demandes");
  // Le rendu en streaming renvoie déjà 200 : on vérifie la page 404 et l'absence du contenu admin.
  await expect(page.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Demandes d'accès" })).toHaveCount(0);
});

test("un visiteur non connecté est redirigé vers /connexion", async ({ page }) => {
  await page.goto("/admin/demandes");
  await expect(page).toHaveURL(/\/connexion/);
});

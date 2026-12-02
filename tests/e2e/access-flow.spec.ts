import { expect, test } from "@playwright/test";
import { login, resetRequester } from "./helpers";

// Ce parcours modifie l'état de la base (demande d'accès, rôle d'organisateur). Pour qu'il puisse
// être rejoué à chaque exécution sans `supabase db reset`, le demandeur est remis à zéro avant
// le test ; aucune relance automatique (retries 0) car une relance partirait d'un état modifié.
test.describe.configure({ retries: 0 });

test.beforeAll(async () => {
  await resetRequester("demandeur@test.local");
});

test("demande d'accès : dépôt, validation par l'architecte, accès aux tournois", async ({ browser }) => {
  const demandeurCtx = await browser.newContext();
  const demandeur = await demandeurCtx.newPage();
  await login(demandeur, "demandeur@test.local");

  await demandeur.goto("/demande-acces");
  await demandeur.getByLabel("Comité").selectOption({ label: "54 – Comité UFOLEP Meurthe-et-Moselle" });
  await demandeur.getByLabel("Fonction").fill("Coordinateur UFOSTREET");
  await demandeur.getByRole("button", { name: "Envoyer la demande" }).click();
  await expect(demandeur.getByText("Votre demande a bien été envoyée")).toBeVisible();

  const architectCtx = await browser.newContext();
  const architecte = await architectCtx.newPage();
  await login(architecte, "architecte@test.local");
  await architecte.goto("/admin/demandes");
  await expect(architecte.getByRole("link", { name: "En attente", exact: true })).toBeVisible();
  const demande = architecte.getByRole("listitem").filter({ hasText: "demandeur@test.local" });
  await expect(demande).toContainText("Coordinateur UFOSTREET");
  await demande.getByRole("button", { name: "Valider" }).click();
  await expect(demande).toHaveCount(0);

  await demandeur.goto("/espace");
  await expect(demandeur.getByRole("heading", { name: "Mes tournois" })).toBeVisible();

  await demandeurCtx.close();
  await architectCtx.close();
});

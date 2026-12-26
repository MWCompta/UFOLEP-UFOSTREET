import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 7 : logo de structure et affiche, saisis par le chargé dans l'onglet Infos.
// Parcours : nom de structure, dépôt d'un logo PNG 1200×400 (réduit à 600 px, PNG) → visible dans
// l'onglet et dans le bandeau de la page publique ; affiche PDF d'une page → aperçu et lien
// « Télécharger l'affiche (PDF) » ; un .svg est refusé avec un message ; « Retirer » le logo le fait
// disparaître de l'onglet et du bandeau public.
test.describe.configure({ mode: "serial", retries: 0 });

const SLUG = `e2e-visuels-${Math.random().toString(36).slice(2, 8)}`;
const STRUCTURE = "Ligue E2E des visuels";
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

let tournamentId = "";
let createdWithLogoId = "";

test.afterAll(async () => {
  // Fichiers des tournois (best-effort), puis les tournois eux-mêmes.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    const bucket = createClient(url, key, { auth: { persistSession: false } }).storage.from("tournament-assets");
    for (const id of [tournamentId, createdWithLogoId].filter(Boolean)) {
      const { data } = await bucket.list(id);
      if (data?.length) await bucket.remove(data.map((f) => `${id}/${f.name}`));
    }
  }
  await deleteE2eTournaments();
});

test("création avec logo : arrivée sur Infos, logo dans le bandeau", async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, "charge54@test.local");
  const structure = "Structure E2E création";

  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Création avec logo");
  await page.getByRole("radio", { name: "Finale départementale" }).check();
  await page.getByLabel("Début", { exact: true }).fill(isoDay(12));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(12));
  await page.getByLabel("Lieu", { exact: true }).fill("Parc de la médiathèque");

  // Aperçu en direct de la carte.
  const preview = page.getByRole("article", { name: "Aperçu de la carte du tournoi" });
  await expect(preview).toContainText("E2E Création avec logo");
  await expect(preview).toContainText("Parc de la médiathèque");

  const logoZone = page.getByRole("group", { name: "Logo de la structure organisatrice" });
  await logoZone.locator("input[type=file]").setInputFiles("tests/e2e/fixtures/logo.png");
  await expect(logoZone.getByRole("status")).toHaveText("Fichier prêt : il sera envoyé à la création du tournoi.");
  await expect(logoZone.getByRole("img", { name: "Structure organisatrice" })).toHaveAttribute("src", /^blob:/);
  await page.getByLabel("Nom de la structure").fill(structure);
  await page.getByRole("radio", { name: "Non", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();

  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos$/, { timeout: 30_000 });
  createdWithLogoId = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(createdWithLogoId, `${SLUG}-creation`);
  await expect(page.getByText("l'envoi des visuels a échoué")).toHaveCount(0);
  // Bandeau et aperçu de l'onglet : le logo enregistré, avec le nom de la structure en texte alternatif.
  const logos = page.getByRole("img", { name: structure });
  await expect(logos).toHaveCount(2);
  for (const img of await logos.all()) {
    await expect(img).toHaveAttribute("src", new RegExp(`/${createdWithLogoId}/logo-\\d+\\.png$`));
  }
  await expect(page.getByLabel("Type d'événement")).toHaveValue("final_departmental");
});

test("logo de structure et affiche : saisie, page publique, refus, retrait", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page, "charge54@test.local");

  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Visuels");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(10));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(10));
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  tournamentId = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(tournamentId, SLUG);
  // Page publique visible seulement après l'ouverture des inscriptions.
  await page.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
  await expect(page.getByText("Modification enregistrée.")).toBeVisible();

  const logoZone = page.getByRole("group", { name: "Logo de la structure organisatrice" });
  const posterZone = page.getByRole("group", { name: "Affiche de l'événement" });

  // Nom de la structure (texte alternatif du logo).
  await page.getByLabel("Nom de la structure").fill(STRUCTURE);
  await page.getByRole("button", { name: "Enregistrer le nom" }).click();
  await expect(page.getByText("Nom de la structure enregistré.")).toBeVisible();

  // Logo : PNG 1200×400 → enregistré en PNG de 600 px de large.
  await logoZone.locator("input[type=file]").setInputFiles("tests/e2e/fixtures/logo.png");
  await expect(logoZone.getByRole("status")).toHaveText("Logo enregistré.", { timeout: 20_000 });
  const preview = logoZone.getByRole("img", { name: STRUCTURE });
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute("src", new RegExp(`/tournament-assets/${tournamentId}/logo-\\d+\\.png$`));
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600);
  await expect(logoZone.getByRole("button", { name: "Remplacer" })).toBeVisible();

  // Affiche PDF d'une page : aperçu (page 1 rendue en image) et lien vers le PDF d'origine.
  await posterZone.locator("input[type=file]").setInputFiles("tests/e2e/fixtures/affiche.pdf");
  await expect(posterZone.getByRole("status")).toHaveText("Affiche enregistrée.", { timeout: 30_000 });
  await expect(posterZone.getByRole("img", { name: "Affiche du tournoi" })).toHaveAttribute(
    "src",
    new RegExp(`/${tournamentId}/affiche-\\d+\\.(webp|jpg)$`),
  );
  await expect(posterZone.getByRole("link", { name: "Télécharger l'affiche (PDF)" })).toHaveAttribute(
    "href",
    new RegExp(`/${tournamentId}/affiche-\\d+\\.pdf$`),
  );

  // Page publique : logo de structure dans le bandeau.
  const publicPage = await page.context().newPage();
  await publicPage.goto(`/t/${SLUG}`);
  await expect(publicPage.getByRole("img", { name: STRUCTURE })).toHaveAttribute(
    "src",
    new RegExp(`/${tournamentId}/logo-\\d+\\.png$`),
  );
  // … et l'affiche en grand (ouvre l'image dans un nouvel onglet), avec le lien vers le PDF d'origine.
  const poster = publicPage.getByRole("img", { name: "Affiche du tournoi E2E Visuels" });
  await expect(poster).toBeVisible();
  await expect(poster).toHaveAttribute("src", new RegExp(`/${tournamentId}/affiche-\\d+\\.(webp|jpg)$`));
  await expect(publicPage.getByRole("link", { name: "Affiche du tournoi E2E Visuels" })).toHaveAttribute("target", "_blank");
  await expect(publicPage.getByRole("link", { name: "Télécharger l'affiche (PDF)" })).toHaveAttribute(
    "href",
    new RegExp(`/${tournamentId}/affiche-\\d+\\.pdf$`),
  );
  // Aperçu de partage : l'affiche.
  await expect(publicPage.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    new RegExp(`/${tournamentId}/affiche-\\d+\\.(webp|jpg)$`),
  );

  // SVG refusé, rien n'est enregistré.
  await logoZone.locator("input[type=file]").setInputFiles({
    name: "logo.svg",
    mimeType: "image/svg+xml",
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'),
  });
  await expect(logoZone.getByRole("status")).toHaveText(/Format non accepté/);
  await expect(preview).toBeVisible();

  // Retirer le logo : disparaît de l'onglet et du bandeau public.
  await logoZone.getByRole("button", { name: "Retirer" }).click();
  await expect(logoZone.getByRole("status")).toHaveText("Logo retiré.");
  await expect(logoZone.getByRole("img")).toHaveCount(0);
  await publicPage.reload();
  await expect(publicPage.getByRole("img", { name: "UFOLEP", exact: true }).first()).toBeVisible();
  await expect(publicPage.getByRole("img", { name: STRUCTURE })).toHaveCount(0);
});

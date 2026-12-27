import { expect, test, type Browser, type Page } from "@playwright/test";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login, resetRequester, serviceClient } from "./helpers";

// Module 9 : parcours du didacticiel (spec § 6). Seul ce fichier se connecte sans le cookie
// `ufostreet-visite=off` (login(..., { tours: true })). Les lignes `tutorial_views` des comptes de
// test sont supprimées avant (connexion directe à la base locale : la table n'accorde ni
// modification ni suppression). Tests en série : chacun part de l'état laissé par le précédent.
test.describe.configure({ mode: "serial", retries: 0 });

const CHARGE = "charge54@test.local";
const ARCHITECTE = "architecte@test.local";
const DEMANDEUR = "demandeur@test.local";

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

let tournamentId: string;

async function profileId(email: string): Promise<string> {
  const { data, error } = await serviceClient().from("profiles").select("id").eq("email", email).single();
  if (error) throw error;
  return data.id;
}

async function seenRows(email: string): Promise<string[]> {
  const { data, error } = await serviceClient()
    .from("tutorial_views")
    .select("tour")
    .eq("user_id", await profileId(email));
  if (error) throw error;
  return data.map((r) => r.tour as string).sort();
}

async function resetTours(...emails: string[]) {
  const ids = await Promise.all(emails.map(profileId));
  const client = await localDb("tutorial.spec");
  try {
    await client.query("delete from public.tutorial_views where user_id = any($1::uuid[])", [ids]);
  } finally {
    await client.end();
  }
}

async function session(browser: Browser, email: string, opts: Parameters<Browser["newContext"]>[0] = {}, tours = true) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  await login(page, email, { tours });
  return { ctx, page };
}

const dialog = (page: Page) => page.getByRole("dialog");
const counter = (page: Page) => dialog(page).getByText(/^\d+ \/ \d+$/);
// La bulle est rendue par le serveur, donc visible avant d'être active : elle ne prend le focus
// qu'une fois hydratée. Avant cela, un clic ou Échap seraient perdus.
const ready = (page: Page) => expect(dialog(page)).toBeFocused();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  await deleteE2eTournaments();
  await resetRequester(DEMANDEUR);
  // Tournoi créé avec le cookie d'opt-out : la création ouvre l'onglet Infos, sans parcours.
  const { ctx, page } = await session(browser, CHARGE, {}, false);
  try {
    await page.goto("/espace/tournois/nouveau");
    await page.getByLabel("Nom du tournoi").fill("E2E Didacticiel");
    await page.getByLabel("Début", { exact: true }).fill(isoDay(400));
    await page.getByLabel("Fin", { exact: true }).fill(isoDay(400));
    await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Toul");
    await page.getByRole("radio", { name: "Non", exact: true }).check();
    await page.getByRole("button", { name: "Créer le tournoi" }).click();
    await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
    tournamentId = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
    await forceTournamentSlug(tournamentId, `e2e-didacticiel-${Math.random().toString(36).slice(2, 8)}`);
  } finally {
    await ctx.close();
  }
  await resetTours(CHARGE, ARCHITECTE, DEMANDEUR);
});

test.afterAll(async () => {
  await deleteE2eTournaments();
});

test("chargée : découverte à la première visite, puis premier tournoi, rejouables depuis l'aide", async ({ browser }) => {
  const { ctx, page } = await session(browser, CHARGE);
  try {
    // 1. Découverte : « 1 / n », Suivant ×2, Passer → enregistrée, ne revient pas.
    await expect(page).toHaveURL(/\/espace$/);
    await expect(dialog(page)).toBeVisible();
    await expect(counter(page)).toHaveText(/^1 \/ \d+$/);
    await expect(dialog(page).getByRole("heading", { name: "Bienvenue dans votre espace" })).toBeVisible();
    await ready(page);
    await dialog(page).getByRole("button", { name: "Suivant" }).click();
    await dialog(page).getByRole("button", { name: "Suivant" }).click();
    await expect(counter(page)).toHaveText(/^3 \/ \d+$/);
    await dialog(page).getByRole("button", { name: "Passer" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => seenRows(CHARGE)).toEqual(["decouverte"]);
    await page.reload();
    await expect(page.getByRole("heading", { name: /^Bonjour/ })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);

    // 2. Premier tournoi à la première ouverture d'un tournoi ; Échap = Passer.
    await page.goto(`/espace/tournois/${tournamentId}/infos`);
    await expect(dialog(page).getByRole("heading", { name: "Préparez dans l'ordre" })).toBeVisible();
    await ready(page);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => seenRows(CHARGE)).toEqual(["decouverte", "premier_tournoi"]);

    // Focus rendu après « Passer » : rejeu sur la même page (l'adresse reprend `?visite=`).
    await page.goto(`/espace/tournois/${tournamentId}/planning`);
    const staffTab = page.getByRole("navigation", { name: "Sections du tournoi" }).getByRole("link", { name: "Staff" });
    await staffTab.focus();
    await page.evaluate(() => window.history.pushState(null, "", `${location.pathname}?visite=premier_tournoi`));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toBeFocused();
    await dialog(page).getByRole("button", { name: "Passer" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(staffTab).toBeFocused();

    // 3. Aide → « Revoir la découverte » : rejouée jusqu'à « Terminer », rien d'enregistré.
    await page.goto("/espace/aide");
    await expect(page.getByRole("link", { name: "Revoir le premier tournoi" })).toHaveAttribute(
      "href",
      /^\/espace\/tournois\/[0-9a-f-]{36}\/infos\?visite=premier_tournoi$/,
    );
    await expect(page.getByRole("link", { name: "Revoir l'administration" })).toHaveCount(0);
    await page.getByRole("link", { name: "Revoir la découverte" }).click();
    await expect(page).toHaveURL(/\/espace\?visite=decouverte$/);
    await expect(counter(page)).toHaveText(/^1 \/ \d+$/);
    const total = Number((await counter(page).textContent())!.split("/")[1]);
    for (let i = 1; i < total; i++) await dialog(page).getByRole("button", { name: "Suivant" }).click();
    await expect(dialog(page).getByRole("button", { name: "Suivant" })).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "Terminer" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(1_000);
    expect(await seenRows(CHARGE)).toEqual(["decouverte", "premier_tournoi"]);
  } finally {
    await ctx.close();
  }
});

test("architecte : parcours administration à l'arrivée sur /admin/demandes", async ({ browser }) => {
  const { ctx, page } = await session(browser, ARCHITECTE);
  try {
    await expect(page).toHaveURL(/\/admin\/demandes/);
    await expect(dialog(page).getByRole("heading", { name: "Le menu d'administration" })).toBeVisible();
    await ready(page);
    await expect(counter(page)).toHaveText(/^1 \/ \d+$/);
    await dialog(page).getByRole("button", { name: "Passer" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => seenRows(ARCHITECTE)).toEqual(["administration"]);
  } finally {
    await ctx.close();
  }
});

test("320 px : bulle en bas de l'écran, sans défilement horizontal, boutons atteignables", async ({ browser }) => {
  // Cookie d'opt-out posé : le rejeu par `?visite=` fonctionne quand même.
  const { ctx, page } = await session(browser, CHARGE, { viewport: { width: 320, height: 640 } }, false);
  try {
    await page.goto("/espace?visite=decouverte");
    await expect(dialog(page)).toBeVisible();
    await ready(page);
    for (let step = 0; step < 2; step++) {
      const box = (await dialog(page).boundingBox())!;
      expect(Math.round(box.y + box.height)).toBe(640);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      for (const name of ["Passer", "Suivant"]) {
        const button = dialog(page).getByRole("button", { name });
        await expect(button).toBeInViewport({ ratio: 1 });
      }
      await dialog(page).getByRole("button", { name: "Suivant" }).click();
    }
    await expect(counter(page)).toHaveText(/^3 \/ \d+$/);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("demandeur sans rôle : aucun parcours, rien d'enregistré, l'aide renvoie à /espace", async ({ browser }) => {
  const { ctx, page } = await session(browser, DEMANDEUR);
  try {
    await expect(page).toHaveURL(/\/espace$/);
    await expect(page.getByRole("heading", { name: "Demande d'accès" })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await page.goto("/espace?visite=decouverte");
    await expect(page.getByRole("heading", { name: "Demande d'accès" })).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await page.goto("/espace/aide");
    await expect(page).toHaveURL(/\/espace$/);
    expect(await seenRows(DEMANDEUR)).toEqual([]);
  } finally {
    await ctx.close();
  }
});

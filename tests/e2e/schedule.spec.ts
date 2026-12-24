import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 3a : planning de rotation, du chargé (assistant, génération, grille, enregistrement,
// publication) au public (public_schedule) et au staff (planning en lecture seule). Les équipes et
// les ateliers sont posés directement en base (clé service) : le parcours d'inscription est couvert
// par tournament-flow.spec.ts. Le serveur doit tourner avec STAFF_TOKEN_KEY.
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORY = "11-14 ans (possiblement mixte)";
/** Huit ateliers en rotation (règle « versus ») et une rupture (Agilité, hors rotation). */
const ROTATION_ACTIVITIES = [
  "Basket 3c3",
  "Foot à 5",
  "Panna",
  "Breaking",
  "Double Dutch",
  "Street Golf",
  "Baseball5",
  "Chase Tag",
];
const RUPTURE_ACTIVITY = "Agilité";
const TEAM_COUNT = 16;

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} est requis`);
  return value;
}

function serviceClient() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function anonClient() {
  return createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client PostgREST connecté en tant que chargé (même chemin que les actions serveur). */
async function managerClient() {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email: "charge54@test.local", password: E2E_PASSWORD });
  if (error) throw error;
  return client;
}

/** Crée un tournoi par l'interface (comité 54) avec la catégorie 11-14 ans ; renvoie son id. */
async function createTournament(page: Page, name: string, startsOn: string, endsOn: string, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill(name);
  await page.getByLabel("Début", { exact: true }).fill(startsOn);
  await page.getByLabel("Fin", { exact: true }).fill(endsOn);
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  await page.goto(`/espace/tournois/${id}/categories`);
  await page.getByLabel(CATEGORY).check();
  await page.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(page.getByRole("list").filter({ hasText: "nés 2013–2016" })).toBeVisible();
  return id;
}

/** Ateliers (8 en rotation + 1 rupture) et 16 équipes confirmées numérotées, posés en base. */
async function seedWorkshopsAndTeams(tournamentId: string) {
  const db = serviceClient();
  const { data: category, error: cErr } = await db
    .from("tournament_categories")
    .select("id")
    .eq("tournament_id", tournamentId)
    .single();
  if (cErr) throw cErr;
  const { data: activities, error: aErr } = await db
    .from("activities")
    .select("id, name, default_rule, default_duration_minutes")
    .is("committee_id", null)
    .in("name", [...ROTATION_ACTIVITIES, RUPTURE_ACTIVITY]);
  if (aErr) throw aErr;
  const byName = new Map(activities.map((a) => [a.name, a]));
  const workshops = [...ROTATION_ACTIVITIES, RUPTURE_ACTIVITY].map((name, i) => {
    const a = byName.get(name);
    if (!a) throw new Error(`Activité « ${name} » absente du catalogue`);
    return {
      tournament_id: tournamentId,
      activity_id: a.id,
      label: name,
      rule: a.default_rule,
      duration_minutes: a.default_duration_minutes,
      sort_order: i,
      in_rotation: name !== RUPTURE_ACTIVITY,
      // Prénoms d'éducateur·rices : fiche d'atelier du chargé seulement, jamais publique.
      educators: i === 0 ? "Samia, Hugo" : "",
    };
  });
  const w = await db.from("workshops").insert(workshops);
  if (w.error) throw w.error;
  const teams = Array.from({ length: TEAM_COUNT }, (_, i) => ({
    tournament_id: tournamentId,
    category_id: category.id,
    number: i + 1,
    name: `Équipe ${String(i + 1).padStart(2, "0")}`,
    referent_name: `Référent ${i + 1}`,
    referent_email: `planning${i + 1}@test.local`,
    status: "confirmed",
    registered_via: "online",
  }));
  const t = await db.from("teams").insert(teams);
  if (t.error) throw t.error;
}

/** Rencontres de rotation lues dans la grille : tour → listes d'étiquettes d'équipes (« n° 3 Équipe 03 »). */
async function readGrid(page: Page): Promise<Map<number, string[][]>> {
  const rounds = await page.getByRole("region", { name: "Grille de rotation (défilable)" }).evaluate((region) => {
    const out: [number, string[][]][] = [];
    for (const tr of Array.from(region.querySelectorAll("tbody tr"))) {
      const th = tr.querySelector('th[scope="row"]');
      const m = /^Tour (\d+)$/.exec(th?.querySelector("span")?.textContent ?? "");
      if (!m) continue;
      const cells = Array.from(tr.querySelectorAll(":scope > td"));
      const matches = cells
        .slice(0, -1) // dernière colonne : équipes au repos
        .map((td) =>
          Array.from(td.querySelectorAll("button[aria-label]"))
            .map((b) => b.getAttribute("aria-label")!)
            .filter((l) => l.startsWith("n° "))
            .map((l) => l.replace(/, tour \d+.*$/, "")),
        )
        .filter((teams) => teams.length > 0);
      out.push([Number(m[1]), matches]);
    }
    return out;
  });
  return new Map(rounds);
}

/**
 * Échange de deux équipes du dernier tour qui crée à coup sûr un adversaire répété :
 * (a contre x, b contre y) devient (b contre x, a contre y), et b a déjà joué x plus tôt (ou a, y).
 * Le conflit est marqué aux tours des deux rencontres : ce dernier tour et `earlier`.
 */
function swapCreatingRepeat(grid: Map<number, string[][]>, round: number) {
  const met = new Map<string, number>();
  const key = (p: string, q: string) => [p, q].sort().join("|");
  for (const [r, matches] of grid) if (r !== round) for (const [p, q] of matches) met.set(key(p, q), r);
  const last = grid.get(round)!;
  for (const [a, x] of last)
    for (const [b, y] of last) {
      if (a === b || a === x || b === x) continue;
      if (met.has(key(b, x))) return { a, b, repeated: [b, x], earlier: met.get(key(b, x))! };
      if (met.has(key(a, y))) return { a, b, repeated: [a, y], earlier: met.get(key(a, y))! };
    }
  throw new Error(`Aucun échange du tour ${round} ne crée d'adversaire répété`);
}

/**
 * Clique un bouton PDF et renvoie le fichier téléchargé (contrôle : en-tête « %PDF- », non vide).
 * Avec PDF_SAMPLE_DIR, le fichier y est aussi copié (exemples joints aux rapports).
 */
async function downloadPdf(page: Page, name: string | RegExp) {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByRole("button", { name }).click(),
  ]);
  const file = await readFile((await download.path())!);
  expect(download.suggestedFilename()).toMatch(/\.pdf$/);
  expect(file.length).toBeGreaterThan(1000);
  expect(file.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  if (process.env.PDF_SAMPLE_DIR)
    await download.saveAs(path.join(process.env.PDF_SAMPLE_DIR, download.suggestedFilename()));
  return file;
}

/** Valeur exacte d'un indicateur du rapport de qualité (cellule de la ligne). */
const qualityValue = (page: Page, name: RegExp) =>
  page.getByRole("region", { name: "Rapport de qualité" }).getByRole("row", { name }).getByRole("cell");

const teamButton = (page: Page, label: string, round: number) =>
  page.getByRole("button", { name: new RegExp(`^${label}, tour ${round}(,|$)`) });

async function runWizardToGrid(page: Page, nextClicks: number) {
  await expect(page.getByRole("heading", { name: "Assistant de planning" })).toBeVisible();
  for (let i = 0; i < nextClicks; i++) await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Générer" }).click();
  await expect(page.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("planning d'une journée : génération, échange, annulation, enregistrement, publication, staff", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  const slug = randomSlug();
  const ctx = await browser.newContext();
  const staffCtx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await login(page, "charge54@test.local");

    const tournamentId = await createTournament(page, "E2E Planning un jour", isoDay(10), isoDay(10), slug);
    await seedWorkshopsAndTeams(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;

    // Tournoi ouvert (la publication est refusée pour un brouillon).
    await page.goto(`${base}/infos`);
    await page.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(page.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");

    // Onglet Planning → assistant (1 jour : horaires, tours, ruptures).
    await page.getByRole("link", { name: "Planning", exact: true }).click();
    await page.waitForURL(`**${base}/planning`);
    await expect(page.getByText(`(${TEAM_COUNT} équipes)`)).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: /^1\. Horaires de chaque jour$/ })).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: "Jours et scénario" })).toHaveCount(0);
    await page.getByRole("button", { name: "Suivant" }).click();
    await expect(page.getByLabel(/Nombre de tours — jour 1/)).toHaveValue("8");
    await page.getByRole("button", { name: "Précédent" }).click();
    await runWizardToGrid(page, 2);

    // Rapport de qualité : aucun adversaire répété, chaque atelier visité une fois, aucun repos.
    const repeatedPairs = qualityValue(page, /Adversaires rencontrés deux fois/);
    await expect(repeatedPairs).toHaveText("0");
    await expect(qualityValue(page, /Passages par atelier/)).toHaveText("1 – 1");
    await expect(qualityValue(page, /Ateliers non visités/)).toHaveText("0");
    const conflictsHeading = page.getByRole("heading", { name: /^Conflits \(/ });
    await expect(conflictsHeading).toHaveText("Conflits (0 bloquant, 0 avertissement)");

    // Grille : 8 tours de 8 rencontres, 16 équipes différentes par tour.
    const grid = await readGrid(page);
    expect([...grid.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const matches of grid.values()) {
      expect(matches).toHaveLength(8);
      expect(new Set(matches.flat()).size).toBe(TEAM_COUNT);
    }

    // Échange de deux équipes → conflit affiché → annuler.
    const { a, b, repeated, earlier } = swapCreatingRepeat(grid, 8);
    await teamButton(page, a, 8).click();
    await teamButton(page, b, 8).click();
    await expect(page.getByRole("status").filter({ hasText: /Tour 8 : .* échangées\./ })).toBeVisible();
    await expect(conflictsHeading).toHaveText(/^Conflits \(0 bloquant, [1-9]\d* avertissements?\)$/);
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: /Avertissement.*se rencontrent 2 fois/ })
        .first(),
    ).toBeVisible();
    // Les deux rencontres de la paire sont marquées : ce tour 8 et le tour de la première.
    for (const round of [earlier, 8])
      for (const label of repeated)
        await expect(teamButton(page, label, round)).toHaveAccessibleName(/conflit attention/);
    await expect(repeatedPairs).not.toHaveText("0");
    await page.getByRole("button", { name: "Annuler la dernière modification" }).click();
    await expect(conflictsHeading).toHaveText("Conflits (0 bloquant, 0 avertissement)");
    for (const round of [earlier, 8])
      for (const label of repeated) await expect(teamButton(page, label, round)).not.toHaveAccessibleName(/conflit/);
    await expect.poll(() => readGrid(page)).toEqual(grid);

    // Enregistrer → révision 1.
    const planningStatus = page.getByRole("region", { name: "Planning" }).getByRole("status");
    await expect(planningStatus).toHaveText("Modifications non enregistrées.");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(planningStatus).toHaveText("Enregistré (révision 1).");

    // Rechargement : le planning enregistré revient tel quel.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Grille de rotation" })).toBeVisible();
    await expect.poll(() => readGrid(page)).toEqual(grid);

    // Publier → version 1.
    await page.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    const publication = page.getByRole("region", { name: "Publication" });
    await expect(publication.getByRole("status")).toContainText("Version 1 publiée le");

    // Lecture publique (anon) : public_schedule renvoie la version 1 avec les rencontres.
    const { data: published, error } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(error).toBeNull();
    expect(published.version).toBe(1);
    const snapshot = published.snapshot as { tournament: { slug: string }; days: unknown[]; teams: unknown[] };
    expect(snapshot.tournament.slug).toBe(slug);
    expect(snapshot.days).toHaveLength(1);
    expect(snapshot.teams).toHaveLength(TEAM_COUNT);

    // Documents (navigateur) : feuilles d'équipe de la version publiée, fiches d'atelier du brouillon.
    const documents = page.getByRole("region", { name: "Documents" });
    await expect(documents.getByRole("heading", { name: "Version publiée (1)" })).toBeVisible();
    await downloadPdf(page, "Toutes les feuilles d'équipe (version 1)");
    await downloadPdf(page, "Toutes les fiches d'atelier (BROUILLON)");
    await downloadPdf(page, "Planning global (toutes catégories) (version 1)");
    await downloadPdf(page, "Planning global par catégorie (BROUILLON)");

    // Fiche d'inscription papier vierge (page d'import) et planche de QR (version publiée).
    await page.goto(`${base}/equipes/import`);
    await downloadPdf(page, "Fiche d'inscription papier (PDF vierge)");
    await page.goto(`${base}/planning/qr`);
    await expect(page.getByRole("heading", { name: "Planche de QR" })).toBeVisible();
    await expect(page.getByRole("img", { name: /^QR code : Équipe n° 1 / })).toBeVisible();
    await expect(page.getByRole("img", { name: /^QR code : Équipe n° 1 / }).locator("svg")).toBeVisible();
    if (process.env.PDF_SAMPLE_DIR)
      await page.screenshot({ path: path.join(process.env.PDF_SAMPLE_DIR, "qr-board.png"), fullPage: true });
    await page.goto(`${base}/planning`);

    // Pages publiques d'une équipe et d'un atelier : PDF de la page (sans éducateur·rice : tests unitaires).
    const visitor = await ctx.browser()!.newContext();
    try {
      const pub = await visitor.newPage();
      await pub.goto(`/t/${slug}/equipe/1`);
      await expect(pub.getByRole("heading", { name: /^Équipe n° 1 / })).toBeVisible();
      await downloadPdf(pub, "Télécharger le PDF");
      const workshopId = (snapshot as unknown as { workshops: { id: string; label: string }[] }).workshops.find(
        (w) => w.label === ROTATION_ACTIVITIES[0],
      )!.id;
      await pub.goto(`/t/${slug}/atelier/${workshopId}`);
      await downloadPdf(pub, "Télécharger le PDF");
    } finally {
      await visitor.close();
    }

    // Atelier au planning : la suppression est refusée avec un message clair.
    await page.goto(`${base}/ateliers`);
    await page.getByRole("button", { name: `Supprimer ${ROTATION_ACTIVITIES[0]}`, exact: true }).click();
    await expect(
      page.getByText("Cet atelier figure au planning : modifiez ou régénérez le planning avant de le supprimer."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: `Supprimer ${ROTATION_ACTIVITIES[0]}`, exact: true })).toBeVisible();

    // Vue staff : la grille publiée (version 1).
    await page.goto(`${base}/staff`);
    await page.getByLabel(/^Libellé/).fill("Planning");
    await page.getByRole("button", { name: "Créer l'accès" }).click();
    const reveal = page.getByRole("region", { name: "Nouvel accès" });
    const staffLink = (await reveal.getByTestId("staff-link").innerText()).trim();

    const staff = await staffCtx.newPage();
    await staff.goto(staffLink);
    await staff.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
    await staff.getByLabel("Votre prénom").fill("Inès");
    await staff.getByRole("button", { name: "Accéder" }).click();
    await staff.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
    await staff.getByText("Planning (version 1)").click();
    await expect(staff.getByText(/^Version 1 publiée le/)).toBeVisible();
    await expect(staff.getByText(/· Tour 1$/)).toBeVisible();
    await expect(staff.getByText(/· Tour 8$/)).toBeVisible();
    const [p, q] = grid.get(1)![0];
    const teamText = (label: string) => label.replace(/^n° (\d+) (.*)$/, "$2");
    await expect(staff.getByText(new RegExp(`${teamText(p)}.* contre .*${teamText(q)}`)).first()).toBeVisible();
    await expect(staff.getByText(`Rupture : ${RUPTURE_ACTIVITY}`)).toBeVisible();
  } finally {
    await staffCtx.close();
    await ctx.close();
  }
});

test("tournoi de deux jours : rotation répartie, suppression du brouillon avec son planning", async ({ browser }) => {
  test.setTimeout(180_000);
  const ctx = await browser.newContext();
  let tournamentId: string;
  try {
    const page = await ctx.newPage();
    page.on("dialog", (d) => d.accept());
    await login(page, "charge54@test.local");

    tournamentId = await createTournament(page, "E2E Planning deux jours", isoDay(20), isoDay(21), randomSlug());
    await seedWorkshopsAndTeams(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;

    await page.goto(`${base}/planning`);
    await expect(page.getByRole("heading", { name: "Jours et scénario" })).toBeVisible();
    await page.getByText("Rotation répartie sur 2 jours").click();
    await expect(page.getByRole("radio", { name: /Rotation répartie sur 2 jours/ })).toBeChecked();
    await page.getByRole("button", { name: "Suivant" }).click();
    await expect(page.getByRole("group", { name: /^Jour 1 — / })).toBeVisible();
    await expect(page.getByRole("group", { name: /^Jour 2 — / })).toBeVisible();
    await page.getByRole("button", { name: "Suivant" }).click();
    await expect(page.getByLabel(/Nombre de tours — jour 1/)).toHaveValue("4");
    await expect(page.getByLabel(/Nombre de tours — jour 2/)).toHaveValue("4");
    await runWizardToGrid(page, 1);

    // Deux jours affichés : intertitres de la grille, tours 1-4 puis 5-8.
    const gridRegion = page.getByRole("region", { name: "Grille de rotation (défilable)" });
    await expect(gridRegion.getByRole("columnheader", { name: /^Jour 1 — / })).toBeVisible();
    await expect(gridRegion.getByRole("columnheader", { name: /^Jour 2 — / })).toBeVisible();
    const grid = await readGrid(page);
    expect([...grid.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    await expect(qualityValue(page, /Adversaires rencontrés deux fois/)).toHaveText("0");

    // Rechargement sans enregistrer : la saisie gardée dans l'onglet est proposée puis reprise.
    await page.reload();
    await expect(page.getByRole("heading", { name: "Saisie non enregistrée retrouvée" })).toBeVisible();
    await page.getByRole("button", { name: "Reprendre ma saisie" }).click();
    await expect(page.getByRole("heading", { name: "Saisie non enregistrée retrouvée" })).toHaveCount(0);
    await expect.poll(() => readGrid(page)).toEqual(grid);

    const planningStatus = page.getByRole("region", { name: "Planning" }).getByRole("status");
    await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(planningStatus).toHaveText("Enregistré (révision 1).");
    // Brouillon : la publication attend l'ouverture du tournoi.
    await expect(
      page.getByText("Le tournoi est encore en brouillon : ouvrez-le avant de publier son planning."),
    ).toBeVisible();
  } finally {
    await ctx.close();
  }

  // Suppression du brouillon par PostgREST (clés différées vers ateliers, catégories, équipes).
  const db = serviceClient();
  const before = await db
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  expect(before.count).toBeGreaterThan(0);
  const manager = await managerClient();
  const { data: deleted, error } = await manager.from("tournaments").delete().eq("id", tournamentId).select("id");
  expect(error).toBeNull();
  expect(deleted).toEqual([{ id: tournamentId }]);
  const after = await db
    .from("schedules")
    .select("tournament_id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  expect(after.count).toBe(0);
  const matchesAfter = await db
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  expect(matchesAfter.count).toBe(0);
});

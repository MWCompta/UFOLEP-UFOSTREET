import { createClient } from "@supabase/supabase-js";
import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Rencontres entre catégories : Mixte (10 équipes) et Féminine (2 équipes) regroupées.
// Parcours : le chargé crée les deux catégories et les regroupe (« Première phase seulement ») ; planning
// généré et enregistré ; « Séparer » → confirmation « Le planning enregistré sera supprimé » (« Annuler »
// d'abord, rien ne change), puis confirmée → planning supprimé ; nouveau regroupement, planning
// régénéré et publié (une rencontre au moins mêle Mixte et Féminine, la grille affiche « Mixte +
// Féminine ») ; tournoi démarré, le tour 1 saisi à la table (filtre de catégorie = rencontres du groupe,
// bloc « Phase finale » par catégorie) ; classement public : un tableau de 12 lignes avec badges, filtre
// Féminine → 2 lignes, rangs 1 et 2 ; écran géant : classement du groupe avec badges ; changer les
// groupes est refusé (PLAY_GROUPS_LOCKED), l'option « Jusqu'à la fin » reste possible (rappel de la page
// Format, bloc « Phase finale » du groupe). Mobile (Pixel 7, puis 390 px) : page Catégories sans
// défilement horizontal.
//
// Horloge : même installation que finals.spec.ts (instantané publié décalé : le tour 2 a commencé il y a
// 30 s), pour que les rencontres du tour 1 soient saisissables à la table sans lancer de créneau.
test.describe.configure({ mode: "serial", retries: 0 });
// Un élément introuvable échoue vite, avec son nom, au lieu d'épuiser le délai du parcours.
test.use({ actionTimeout: 30_000 });

const MIXTE = "Mixte";
const FEMININE = "Féminine";
const GROUP = `${MIXTE} + ${FEMININE}`;
const ROTATION_ACTIVITIES = ["Basket 3c3", "Foot à 5", "Panna", "Breaking", "Double Dutch", "Street Golf"];
/** Équipes n° 1 et 2 : Féminine ; n° 3 à 12 : Mixte. */
const FEMININE_COUNT = 2;
const TEAM_COUNT = 12;
/** Pages publiques et écran : signal Realtime ou relecture toutes les 10 s. */
const REREAD = 15_000;
const LOCKED = "Le tournoi a commencé (résultat saisi ou créneau lancé) : les groupes ne peuvent plus changer.";
const FORMAT_REMINDER =
  "Un groupe fusionné jusqu'à la fin qualifie autant d'équipes qu'une catégorie seule, quelle que soit leur catégorie.";

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} est requis`);
  return value;
}

const serviceClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

const anonClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** Connexion directe à la base locale (même garde-fou que deleteE2eTournaments). */
async function localDb() {
  const connectionString = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, "");
  if (host.includes("supabase.co") || !["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`play-groups.spec refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

type SnapTeam = { teamId: string; number: number | null; name: string };
type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
  teams: (SnapTeam & { categoryId: string })[];
  matches: { phase: string; round: number | null; workshopLabel: string; teams: SnapTeam[] }[];
};

const teamLabel = (t: { number: number | null; name: string }) => `n° ${t.number} ${t.name}`;

/** Tournoi d'une journée (aujourd'hui) créé par l'interface, catégories libres Mixte puis Féminine. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Groupes de rencontre");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  for (const [label, gender] of [
    [MIXTE, "Possiblement mixte"],
    [FEMININE, "Féminin"],
  ]) {
    await page.goto(`/espace/tournois/${id}/categories`);
    await page.getByText("Ajouter une catégorie libre").click();
    await page.getByLabel("Libellé").fill(label);
    await page.getByLabel("Règle de genre").selectOption({ label: gender });
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await page.waitForURL(/\/categories\?ok=1/);
  }
  return id;
}

/** Ateliers (6 en rotation) et 12 équipes confirmées (n° 1–2 Féminine, n° 3–12 Mixte), posés en base. */
async function seed(tournamentId: string) {
  const db = serviceClient();
  const { data: cats, error: cErr } = await db
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", tournamentId);
  if (cErr) throw cErr;
  const catId = (label: string) => cats.find((c) => c.label === label)!.id as string;
  const { data: activities, error: aErr } = await db
    .from("activities")
    .select("id, name, default_rule, default_duration_minutes")
    .is("committee_id", null)
    .in("name", ROTATION_ACTIVITIES);
  if (aErr) throw aErr;
  const w = await db.from("workshops").insert(
    ROTATION_ACTIVITIES.map((name, i) => {
      const a = activities.find((x) => x.name === name)!;
      return {
        tournament_id: tournamentId,
        activity_id: a.id,
        label: name,
        rule: a.default_rule,
        duration_minutes: a.default_duration_minutes,
        sort_order: i,
        in_rotation: true,
      };
    }),
  );
  if (w.error) throw w.error;
  const t = await db.from("teams").insert(
    Array.from({ length: TEAM_COUNT }, (_, i) => ({
      tournament_id: tournamentId,
      category_id: catId(i < FEMININE_COUNT ? FEMININE : MIXTE),
      number: i + 1,
      name: `Équipe ${String(i + 1).padStart(2, "0")}`,
      referent_name: `Référent ${i + 1}`,
      referent_email: `groupes${i + 1}@test.local`,
      status: "confirmed",
      registered_via: "online",
    })),
  );
  if (t.error) throw t.error;
}

/** Décale tous les horaires de l'instantané publié pour que le tour 2 ait commencé il y a 30 s. */
async function startRoundTwoNow(tournamentId: string) {
  const client = await localDb();
  try {
    const { rows } = await client.query<{ snapshot: Snap }>(
      "select published_snapshot as snapshot from public.schedules where tournament_id = $1",
      [tournamentId],
    );
    const snapshot = rows[0].snapshot;
    const round2 = snapshot.timeline.find((e) => e.kind === "round" && e.round === 2)!;
    const offset = Date.now() - 30_000 - Date.parse(round2.start);
    const shift = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(shift);
      if (value && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value).map(([k, v]) => [
            k,
            ["start", "end", "plannedAt"].includes(k) && typeof v === "string"
              ? new Date(Date.parse(v) + offset).toISOString()
              : shift(v),
          ]),
        );
      return value;
    };
    const shifted = shift(snapshot) as Snap;
    const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
    const parisTime = new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris",
    });
    for (const day of shifted.days) {
      const first = shifted.timeline.find((e) => e.dayIndex === day.dayIndex);
      if (!first) continue;
      day.date = parisDate.format(new Date(first.start));
      day.startTime = parisTime.format(new Date(first.start));
    }
    await client.query("update public.schedules set published_snapshot = $2 where tournament_id = $1", [
      tournamentId,
      JSON.stringify(shifted),
    ]);
  } finally {
    await client.end();
  }
}

/** Génère le planning (assistant par défaut) et l'enregistre. */
async function generateAndSave(page: Page, base: string) {
  await page.goto(`${base}/planning`);
  for (let i = 0; i < 2; i++) await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Générer" }).click();
  await expect(page.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(page.getByRole("region", { name: "Planning", exact: true }).getByRole("status")).toHaveText(
    /^Enregistré \(révision \d+\)\.$/,
  );
}

/** Nombre de lignes d'une table du tournoi (rencontres, planning). */
async function countRows(table: "matches" | "schedules", tournamentId: string) {
  const { count, error } = await serviceClient()
    .from(table)
    .select("*", { count: "exact", head: true })
    .eq("tournament_id", tournamentId);
  if (error) throw error;
  return count;
}

async function createStaffLink(page: Page, tournamentId: string, label: string, role: string) {
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill(label);
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: role });
  // Expiration explicite (lendemain midi) : celle par défaut peut déjà être passée en soirée (date UTC).
  await page.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
  await page.getByRole("button", { name: "Créer l'accès" }).click();
  const link = page.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
  await expect(link).toBeVisible();
  return (await link.innerText()).trim();
}

async function openStaffLink(browser: Browser, link: string, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await page.getByLabel("Votre prénom").fill(name);
  await page.getByRole("button", { name: "Accéder" }).click();
  await page.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  return { ctx, page };
}

/** La page tient dans la largeur de l'écran : aucun défilement horizontal. */
async function expectNoHorizontalScroll(page: Page, what: string) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  expect(fits, `${what} tient dans la largeur d'un téléphone`).toBe(true);
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("rencontres entre catégories : regroupement, planning, saisie, classement, verrou", async ({ browser }) => {
  test.setTimeout(420_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;
    await charge.goto(`${base}/format`);
    await charge.getByRole("radio", { name: "Demi-finales + finale", exact: true }).check();
    await charge.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Modification enregistrée." })).toBeVisible();
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(charge.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");

    // 1. Page Catégories : regrouper Mixte + Féminine (aucun planning : pas de confirmation).
    const editor = charge.getByRole("region", { name: "Rencontres entre catégories" });
    const status = editor.getByRole("status");
    const groupsList = editor.getByRole("list", { name: "Groupes de rencontre" });
    const regroup = async () => {
      await editor.getByRole("checkbox", { name: new RegExp(`^${MIXTE}`) }).check();
      await editor.getByRole("checkbox", { name: new RegExp(`^${FEMININE}`) }).check();
      await editor.getByRole("button", { name: "Regrouper" }).click();
      await expect(status).toHaveText("Groupes enregistrés.");
      await expect(groupsList.getByRole("listitem")).toHaveCount(1);
      await expect(groupsList).toContainText(GROUP);
    };
    await charge.goto(`${base}/categories`);
    await expect(groupsList.getByRole("listitem")).toHaveCount(2);
    await regroup();
    await expect(editor.getByRole("radio", { name: "Première phase seulement" })).toBeChecked();
    await expect(editor.getByRole("radio", { name: "Jusqu'à la fin" })).not.toBeChecked();

    // 2. Planning enregistré, puis « Séparer » : confirmation ; « Annuler » ne change rien.
    await generateAndSave(charge, base);
    expect(await countRows("matches", tournamentId)).toBeGreaterThan(0);
    await charge.goto(`${base}/categories`);
    const split = editor.getByRole("button", { name: `Séparer ${GROUP}` });
    const confirmation = editor.getByRole("alertdialog");
    await split.click();
    await expect(confirmation).toHaveAccessibleName("Le planning enregistré sera supprimé : il faudra le régénérer.");
    await confirmation.getByRole("button", { name: "Annuler" }).click();
    await expect(confirmation).toHaveCount(0);
    await charge.reload();
    await expect(groupsList.getByRole("listitem")).toHaveCount(1);
    expect(await countRows("schedules", tournamentId)).toBe(1);

    // Confirmée : groupes séparés, planning supprimé (rencontres et brouillon).
    await split.click();
    await confirmation.getByRole("button", { name: "Supprimer le planning et changer les groupes" }).click();
    await expect(status).toHaveText("Groupes enregistrés.");
    await expect(groupsList.getByRole("listitem")).toHaveCount(2);
    expect(await countRows("schedules", tournamentId)).toBe(0);
    expect(await countRows("matches", tournamentId)).toBe(0);

    // Nouveau regroupement (plus de planning : pas de confirmation).
    await regroup();

    // 3. Mobile : page Catégories sans défilement horizontal (Pixel 7, puis 390 px).
    const mobileCtx = await browser.newContext({ ...devices["Pixel 7"] });
    contexts.push(mobileCtx);
    const mobile = await mobileCtx.newPage();
    await login(mobile, "charge54@test.local");
    await mobile.goto(`${base}/categories`);
    await expect(mobile.getByRole("region", { name: "Rencontres entre catégories" })).toContainText(GROUP);
    await expectNoHorizontalScroll(mobile, "La page Catégories (Pixel 7)");
    await mobile.setViewportSize({ width: 390, height: 844 });
    await expectNoHorizontalScroll(mobile, "La page Catégories (390 px)");

    // 4. Planning du groupe : la grille affiche « Mixte + Féminine » et les badges ; publication.
    await generateAndSave(charge, base);
    const grid = charge.getByRole("region", { name: "Grille de rotation (défilable)" });
    await expect(
      grid.getByRole("button", { name: new RegExp(`^Rencontre — Tour 1, .*, ${escapeRegExp(GROUP)}\\. `) }),
    ).toHaveCount(ROTATION_ACTIVITIES.length);
    await expect(grid.getByRole("button", { name: new RegExp(`\\(${FEMININE}\\), tour 1$`) })).toHaveCount(
      FEMININE_COUNT,
    );
    await charge.getByRole("button", { name: /^Publier le planning/ }).click();
    await expect(charge.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText("publiée le");

    const { data: published, error: pubErr } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(pubErr).toBeNull();
    const snap = published.snapshot as Snap;
    const categoryOf = new Map(snap.teams.map((t) => [t.teamId, t.categoryId]));
    const rotation = snap.matches.filter((m) => m.phase === "rotation");
    const mixed = rotation.filter((m) => new Set(m.teams.map((t) => categoryOf.get(t.teamId))).size > 1);
    expect(mixed.length, "une rencontre au moins mêle Mixte et Féminine").toBeGreaterThan(0);

    await startRoundTwoNow(tournamentId);
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();

    // 5. Table de marque : le tour 1 saisi (le plus petit numéro gagne 20 − n° à 0 : les deux
    // Féminine, n° 1 et 2, ont des classements distincts).
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque");
    const table = await openStaffLink(browser, tableLink, "Tableprenom");
    contexts.push(table.ctx);
    const tp = table.page;
    tp.on("dialog", (d) => d.accept());
    await tp.goto("/staff/table");
    const round1 = rotation.filter((m) => m.round === 1);
    expect(round1).toHaveLength(ROTATION_ACTIVITIES.length);
    const dialog = tp.getByRole("dialog");
    for (const m of round1) {
      expect(m.teams).toHaveLength(2);
      const [a, b] = m.teams.map(teamLabel);
      await tp
        .getByRole("button", {
          name: new RegExp(`^Tour 1 · ${escapeRegExp(m.workshopLabel)} · ${escapeRegExp(`${a} contre ${b}`)} : `),
        })
        .click();
      const winner = Math.min(...m.teams.map((t) => t.number!));
      for (const t of m.teams)
        await dialog.getByLabel(`Score de ${teamLabel(t)}`, { exact: true }).fill(t.number === winner ? String(20 - winner) : "0");
      await dialog.getByRole("button", { name: "Valider" }).click();
      await expect(dialog.getByRole("status")).toContainText("Enregistré ✓");
      await dialog.getByRole("button", { name: "Fermer" }).click();
      await expect(dialog).toHaveCount(0);
    }
    // Filtre Féminine de la table : toutes les rencontres du groupe (Mixte seules comprises).
    const round1Cells = tp.getByRole("button", { name: /^Tour 1 · .* : saisi ✓$/ });
    await expect(round1Cells).toHaveCount(ROTATION_ACTIVITIES.length);
    const tableCategory = tp.getByRole("combobox", { name: /^Catégorie/ });
    await tableCategory.selectOption({ label: FEMININE });
    await expect(round1Cells).toHaveCount(ROTATION_ACTIVITIES.length);
    await tableCategory.selectOption({ label: "Toutes" });
    // Phase finale « Première phase seulement » : une unité par catégorie.
    const finalsPanel = tp.getByRole("region", { name: "Phase finale", exact: true });
    await expect(finalsPanel.getByRole("heading", { level: 3 })).toHaveText(
      [`${MIXTE} · non qualifiable`, `${FEMININE} · non qualifiable`],
      { timeout: REREAD },
    );

    // 6. Classement public : un tableau de 12 lignes avec badges ; filtre Féminine → rangs 1 et 2.
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const pub = await visitorCtx.newPage();
    await pub.goto(`/t/${slug}/classement`);
    await expect(pub.getByRole("tablist")).toHaveCount(0);
    const groupTable = pub.getByRole("table", { name: `Classement ${GROUP}` });
    const bodyRows = groupTable.locator("tbody").getByRole("row");
    await expect(bodyRows).toHaveCount(TEAM_COUNT, { timeout: REREAD });
    // Résultats lus : les vainqueurs du tour 1 ont leurs points (J = 1).
    await expect(bodyRows.first().getByRole("cell").nth(3)).toHaveText("1", { timeout: REREAD });
    await expect(groupTable.getByText(MIXTE, { exact: true })).toHaveCount(TEAM_COUNT - FEMININE_COUNT);
    await expect(groupTable.getByText(FEMININE, { exact: true })).toHaveCount(FEMININE_COUNT);
    const filter = pub.getByRole("group", { name: "Filtrer par catégorie" });
    await expect(filter.getByRole("button", { name: "Toutes" })).toHaveAttribute("aria-pressed", "true");
    await filter.getByRole("button", { name: FEMININE, exact: true }).click();
    await expect(filter.getByRole("button", { name: FEMININE, exact: true })).toHaveAttribute("aria-pressed", "true");
    const feminineRows = pub.getByRole("table", { name: `Classement ${FEMININE}` }).locator("tbody").getByRole("row");
    await expect(feminineRows).toHaveCount(FEMININE_COUNT);
    for (const [i, n] of [1, 2].entries()) {
      await expect(feminineRows.nth(i).getByRole("cell").nth(0)).toHaveText(String(i + 1));
      await expect(feminineRows.nth(i).getByRole("cell").nth(1)).toHaveText(`n° ${n} Équipe 0${n}`);
    }

    // 7. Écran géant : classement du groupe (première vue), badge de catégorie par équipe.
    const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    contexts.push(screenCtx);
    const screen = await screenCtx.newPage();
    await screen.goto(`/t/${slug}/ecran`);
    const screenStandings = screen.getByRole("region", { name: `Classement ${GROUP}` });
    await expect(screenStandings).toBeVisible({ timeout: REREAD });
    await expect(screenStandings.getByText(FEMININE, { exact: true }).first()).toBeVisible();
    await expect(screenStandings.getByText(MIXTE, { exact: true }).first()).toBeVisible();

    // 8. Après un résultat : la composition des groupes ne change plus ; l'option de fusion, si.
    await charge.goto(`${base}/categories`);
    await split.click();
    await expect(status).toHaveText(LOCKED);
    await expect(confirmation).toHaveCount(0);
    await charge.reload();
    await expect(groupsList.getByRole("listitem")).toHaveCount(1);
    expect(await countRows("matches", tournamentId)).toBe(rotation.length);

    await editor.getByRole("radio", { name: "Jusqu'à la fin" }).check();
    await expect(status).toHaveText("Groupes enregistrés.");
    await charge.goto(`${base}/format`);
    await expect(charge.getByText(FORMAT_REMINDER)).toBeVisible();
    // Bloc « Phase finale » de la table : une seule unité, le groupe.
    await tp.reload();
    await expect(finalsPanel.getByRole("heading", { level: 3 })).toHaveText([`Groupe ${GROUP} · non qualifiable`], {
      timeout: REREAD,
    });
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});

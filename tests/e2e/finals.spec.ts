import { createClient } from "@supabase/supabase-js";
import { devices, expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { computeMatchPoints } from "../../src/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES } from "../../src/domain/scoring/rules";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 5 : phase finale conduite par la table de marque, de la qualification au classement final.
// Parcours : le chargé règle « Demi-finales + finale » avec petite finale, publie un planning (16 équipes,
// 2 catégories) et démarre le tournoi ; toutes les rencontres de 11-14 ans sont saisies (RPC de saisie
// avec la session du chargé, sauf une, saisie par la table) → catégorie qualifiable ; « Qualifier » →
// tableau sur `/t/<slug>/finale`, lien « Phase finale » sur la page du tournoi, format figé ;
// « Annuler la qualification » avant tout lancement → format de nouveau modifiable ; nouvelle
// qualification ; correction d'une rotation refusée (« Annulez d'abord la qualification de la
// catégorie ») ; période 1 des deux demi-finales lancée au chrono (retard du jour inchangé), saisies,
// terminées (une égalité tranchée par la table, mort subite) → finale et petite finale remplies ; finale
// jouée, petite finale : forfait de la mauvaise équipe, rouverte avec motif, forfait de la bonne équipe
// → `/finale` montre le vainqueur, `/classement` le classement final (colonne « Place », 1er à 4e),
// l'écran géant la phase finale puis le podium final. Contrôle mobile : `/finale` sans défilement horizontal.
//
// Horloge : même installation que live.spec.ts (instantané publié décalé : le tour 2 a commencé il y a
// 30 s), pour que la rencontre du tour 1 saisie par la table soit « manquant » (délai passé).
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORIES = ["11-14 ans (possiblement mixte)", "15-17 ans (possiblement mixte)"];
const QUALIFIED = CATEGORIES[0];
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
const TEAM_COUNT = 16;
/** Barème des ateliers : duel (score) partout, pour un classement préliminaire prévisible. */
const VERSUS = UFOSTREET_DEFAULT_RULES.versus;
const SCORING = { forfeitPoints: 0, forfeitScore: 3 };
const REASON = "Motifsecret erreur de feuille";
/** Écran et pages publiques : signal Realtime ou relecture toutes les 10 s. */
const REREAD = 12_000;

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
    throw new Error(`finals.spec refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
  teams: { teamId: string; number: number | null; name: string; categoryId: string }[];
  matches: {
    phase: string;
    round: number | null;
    workshopLabel: string;
    categoryLabel: string;
    teams: { teamId: string; number: number | null; name: string }[];
  }[];
};

type Finals = {
  categories: {
    categoryId: string;
    seeds: { seed: number; teamId: string }[];
    matches: { label: string; teamA: string | null; teamB: string | null; winner: string | null; done: boolean }[];
  }[];
};

const teamLabel = (t: { number: number | null; name: string }) => `n° ${t.number} ${t.name}`;

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Phase finale");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Oui", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  const id = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(id, slug);
  await page.goto(`/espace/tournois/${id}/categories`);
  for (const c of CATEGORIES) await page.getByLabel(c).check();
  await page.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(page.getByRole("list").filter({ hasText: "nés 2010–2012" })).toBeVisible();
  return id;
}

/** Ateliers (8 en rotation, barème duel) et 16 équipes confirmées (8 par catégorie), posés en base. */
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
    .select("id, name, default_duration_minutes")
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
        rule: VERSUS,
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
      category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
      number: i + 1,
      name: `Équipe ${String(i + 1).padStart(2, "0")}`,
      referent_name: `Référent ${i + 1}`,
      referent_email: `finale${i + 1}@test.local`,
      status: "confirmed",
      registered_via: "online",
    })),
  );
  if (t.error) throw t.error;
  return catId(QUALIFIED);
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

/**
 * Saisit toutes les rencontres de la catégorie sauf `skip` avec la session du chargé (`save_match_result`,
 * comme la table) : dans chaque duel, l'équipe au plus petit numéro gagne (score 20 − numéro), d'où un
 * classement préliminaire sans égalité en tête (n° 1 invaincu).
 */
async function enterCategoryResults(
  tournamentId: string,
  categoryId: string,
  skip: { round: number; workshop: string; teamIds: string[] },
) {
  const db = await localDb();
  let rows: { id: string; round: number | null; workshop: string; teams: { id: string; number: number }[] }[];
  try {
    ({ rows } = await db.query(
      `select m.id, m.round, w.label as workshop,
              json_agg(json_build_object('id', t.id, 'number', t.number) order by mt.position) as teams
         from public.matches m
         join public.workshops w on w.id = m.workshop_id
         join public.match_teams mt on mt.match_id = m.id
         join public.teams t on t.id = mt.team_id
        where m.tournament_id = $1 and m.category_id = $2
        group by m.id, m.round, w.label`,
      [tournamentId, categoryId],
    ));
  } finally {
    await db.end();
  }
  const supabase = anonClient();
  const { error: authErr } = await supabase.auth.signInWithPassword({
    email: "charge54@test.local",
    password: E2E_PASSWORD,
  });
  if (authErr) throw authErr;
  let skipped = 0;
  for (const m of rows) {
    if (m.round === skip.round && m.workshop === skip.workshop && m.teams.every((t) => skip.teamIds.includes(t.id))) {
      skipped++;
      continue;
    }
    if (m.teams.length !== 2) throw new Error(`rencontre à ${m.teams.length} équipes inattendue`);
    const entries = m.teams.map((t) => ({ teamId: t.id, score: 20 - t.number }));
    const points = computeMatchPoints(VERSUS, entries, SCORING);
    const teams = entries.map((e, i) => ({
      teamId: e.teamId,
      score: e.score,
      success: null,
      place: null,
      winner: null,
      forfeit: false,
      card: null,
      coachDuelWon: null,
      points: points[i].points,
      outcome: points[i].outcome,
      goalsFor: points[i].goalsFor,
      goalsAgainst: points[i].goalsAgainst,
    }));
    const { error } = await supabase.rpc("save_match_result", {
      p_match_id: m.id,
      p_expected_version: 0,
      p_teams: teams,
      p_reason: null,
    });
    if (error) throw new Error(`save_match_result : ${error.message}`);
  }
  expect(skipped, "une seule rencontre laissée à la table").toBe(1);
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

/** Phase finale lue par le public (`public_finals`). */
async function publicFinals(slug: string) {
  const { data, error } = await anonClient().rpc("public_finals", { p_slug: slug });
  expect(error).toBeNull();
  return data as Finals;
}

/** Retard du jour lu par le public (`public_live`), en secondes (0 sans retard). */
async function totalDelaySeconds(slug: string) {
  const { data, error } = await anonClient().rpc("public_live", { p_slug: slug });
  expect(error).toBeNull();
  return ((data as { delays: { seconds: number }[] }).delays ?? []).reduce((s, d) => s + d.seconds, 0);
}

/** Saisit une période « score » d'une rencontre ouverte à la table, puis attend sa mention « saisie ». */
async function enterScore(match: Locator, label: string, idx: number, a: string, b: string, names: [string, string]) {
  const period = match
    .getByRole("list", { name: `Périodes, ${label}` })
    .getByRole("listitem")
    .nth(idx);
  await period.getByLabel(names[0], { exact: true }).fill(a);
  await period.getByLabel(names[1], { exact: true }).fill(b);
  await period.getByRole("button", { name: "Enregistrer" }).click();
  await expect(period).toContainText("· saisie");
}

/** Saisit une période « point au vainqueur ». */
async function enterWinnerPoint(match: Locator, label: string, idx: number, winner: string) {
  const period = match
    .getByRole("list", { name: `Périodes, ${label}` })
    .getByRole("listitem")
    .nth(idx);
  await period.getByRole("radio", { name: winner, exact: true }).check();
  await period.getByRole("button", { name: "Enregistrer" }).click();
  await expect(period).toContainText("· saisie");
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("phase finale : qualification, annulation, périodes au chrono, classement final", async ({ browser }) => {
  test.setTimeout(420_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    // 1. Le chargé règle la phase finale (demi-finales + petite finale), publie et démarre.
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    const categoryId = await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;
    await charge.goto(`${base}/format`);
    await charge.getByRole("radio", { name: "Demi-finales + finale", exact: true }).check();
    await charge.getByLabel("Petite finale (3e place)").selectOption("oui");
    await charge.getByLabel("En cas d'égalité en phase finale").selectOption("sudden_death");
    await charge.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Modification enregistrée." })).toBeVisible();
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(charge.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");
    await charge.goto(`${base}/planning`);
    for (let i = 0; i < 2; i++) await charge.getByRole("button", { name: "Suivant" }).click();
    await charge.getByRole("button", { name: "Générer" }).click();
    await expect(charge.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
    await charge.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(charge.getByRole("region", { name: "Planning" }).getByRole("status")).toHaveText(
      "Enregistré (révision 1).",
    );
    await charge.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    await expect(charge.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText(
      "Version 1 publiée le",
    );
    await startRoundTwoNow(tournamentId);
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();

    const { data: published, error: pubErr } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(pubErr).toBeNull();
    const snap = published.snapshot as Snap;
    const names = new Map(snap.teams.map((t) => [t.teamId, teamLabel(t)]));
    const nameOf = (id: string | null) => names.get(id ?? "") ?? "?";
    // Rencontre du tour 1 laissée à la table (délai passé : « manquant »).
    const late = snap.matches.find((m) => m.phase === "rotation" && m.round === 1 && m.categoryLabel === QUALIFIED)!;
    const [C, D] = late.teams.map(teamLabel);
    await enterCategoryResults(tournamentId, categoryId, {
      round: 1,
      workshop: late.workshopLabel,
      teamIds: late.teams.map((t) => t.teamId),
    });

    // 2. Table de marque : une rencontre manque → non qualifiable ; saisie → qualifiable.
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque");
    const table = await openStaffLink(browser, tableLink, "Tableprenom");
    contexts.push(table.ctx);
    const tp = table.page;
    tp.on("dialog", (d) => d.accept());
    await tp.goto("/staff/table");
    const finalsPanel = tp.getByRole("region", { name: "Phase finale", exact: true });
    const categoryBlock = finalsPanel
      .getByRole("listitem")
      .filter({ has: tp.getByRole("heading", { name: new RegExp(`^${escapeRegExp(QUALIFIED)} · `) }) });
    await expect(categoryBlock.getByRole("heading", { level: 3 })).toHaveText(`${QUALIFIED} · non qualifiable`, {
      timeout: 15_000,
    });
    await expect(categoryBlock).toContainText("Non qualifiable : 1 rencontre du classement préliminaire à saisir.");

    const cellName = (state: string) =>
      new RegExp(`^Tour 1 · ${escapeRegExp(late.workshopLabel)} · ${escapeRegExp(`${C} contre ${D}`)} : ${state}$`);
    await tp.getByRole("button", { name: cellName("manquant") }).click();
    const dialog = tp.getByRole("dialog");
    // Le plus petit numéro gagne, comme les autres rencontres.
    const [lo, hi] = late.teams[0].number! < late.teams[1].number! ? [C, D] : [D, C];
    await dialog.getByLabel(`Score de ${lo}`, { exact: true }).fill("5");
    await dialog.getByLabel(`Score de ${hi}`, { exact: true }).fill("1");
    await dialog.getByRole("button", { name: "Valider" }).click();
    await expect(dialog.getByRole("status")).toContainText("Enregistré ✓");
    await dialog.getByRole("button", { name: "Fermer" }).click();
    await expect(dialog).toHaveCount(0);

    // Qualifiable : les 4 premiers du classement préliminaire, dans l'ordre (n° 1 à 4).
    await expect(categoryBlock.getByRole("heading", { level: 3 })).toHaveText(`${QUALIFIED} · qualifiable`, {
      timeout: 15_000,
    });
    // Ordre lu sur la table (il dépend des adversaires tirés par le planning), n° 1 invaincu en tête.
    const top4 = (await categoryBlock.getByRole("listitem").allInnerTexts()).map((s) => s.trim());
    expect(top4).toHaveLength(4);
    expect(top4[0]).toBe(teamLabel(snap.teams.find((t) => t.number === 1)!));
    const qualify = async () => {
      await categoryBlock.getByRole("button", { name: `Qualifier ${QUALIFIED}` }).click();
      await expect(finalsPanel.getByRole("status")).toHaveText(`${QUALIFIED} qualifiée : tableau généré.`);
      await expect(categoryBlock.getByRole("heading", { level: 3 })).toHaveText(`${QUALIFIED} · qualifiée`);
    };
    await qualify();

    // Public : tableau sur /finale, lien « Phase finale » sur la page du tournoi.
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const pub = await visitorCtx.newPage();
    await pub.goto(`/t/${slug}`);
    await expect(pub.getByRole("link", { name: "Phase finale" })).toBeVisible();
    await pub.goto(`/t/${slug}/finale`);
    await expect(pub.getByRole("heading", { name: "Demi-finales" })).toBeVisible({ timeout: REREAD });
    await expect(pub.getByRole("article", { name: "Demi-finale 1" })).toContainText(top4[0]);
    await expect(pub.getByRole("article", { name: "Demi-finale 1" })).toContainText(top4[3]);
    await expect(pub.getByRole("article", { name: "Finale", exact: true })).toBeVisible();
    await expect(pub.getByRole("article", { name: "Petite finale" })).toBeVisible();

    // Format figé tant qu'une catégorie est qualifiée.
    await charge.goto(`${base}/format`);
    await expect(charge.getByRole("status").filter({ hasText: "Le format est figé" })).toBeVisible();
    await expect(charge.getByRole("radio", { name: "Demi-finales + finale", exact: true })).toBeDisabled();
    await expect(charge.getByRole("button", { name: "Enregistrer", exact: true })).toHaveCount(0);

    // 3. Annulation avant tout lancement : plus de tableau, format modifiable ; puis nouvelle qualification.
    await categoryBlock.getByRole("button", { name: "Annuler la qualification" }).click();
    await expect(finalsPanel.getByRole("status")).toHaveText(`Qualification de ${QUALIFIED} annulée.`);
    await expect(categoryBlock.getByRole("heading", { level: 3 })).toHaveText(`${QUALIFIED} · qualifiable`);
    expect((await publicFinals(slug)).categories).toHaveLength(0);
    await pub.reload();
    await expect(pub.getByRole("status").filter({ hasText: "La phase finale n'a pas encore commencé." })).toBeVisible();
    await charge.reload();
    await expect(charge.getByRole("status").filter({ hasText: "Le format est figé" })).toHaveCount(0);
    await expect(charge.getByRole("radio", { name: "Demi-finales + finale", exact: true })).toBeEnabled();
    await qualify();

    // 4. Catégorie qualifiée : correction d'une rotation refusée.
    await tp.getByRole("button", { name: cellName("saisi ✓") }).click();
    await dialog.getByLabel(`Score de ${hi}`, { exact: true }).fill("2");
    await dialog.getByLabel(/^Motif de la correction/).fill(REASON);
    await dialog.getByRole("button", { name: "Valider" }).click();
    await expect(dialog.getByRole("alert")).toContainText("Annulez d'abord la qualification de la catégorie");
    await dialog.getByRole("button", { name: "Fermer" }).click();

    // Écran géant (autre navigateur, 16:9) : la table affiche la phase finale.
    const screenCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    contexts.push(screenCtx);
    const screen = await screenCtx.newPage();
    await screen.goto(`/t/${slug}/ecran`);
    const livePanel = tp.getByRole("region", { name: "Déroulé en direct" });
    await livePanel.getByRole("button", { name: "Phase finale", exact: true }).click();
    const screenFinals = screen.getByRole("region", { name: "Phase finale" });
    await expect(screenFinals).toBeVisible({ timeout: REREAD });
    await expect(screenFinals).toContainText(top4[0].replace(/^n° \d+ /, "")); // l'écran affiche « n° X Nom »

    // 5. Lancer la période 1 des deux demi-finales (série cochée par défaut) : retard inchangé.
    const delayBefore = await totalDelaySeconds(slug);
    const launchGroup = livePanel.getByRole("group", { name: "Phase finale : périodes à lancer" });
    await expect(launchGroup.getByRole("checkbox")).toHaveCount(2);
    for (const box of await launchGroup.getByRole("checkbox").all()) await expect(box).toBeChecked();
    await launchGroup.getByRole("button", { name: "Lancer la période" }).click();
    await expect(
      livePanel.getByRole("status").filter({ hasText: "Période lancée (6 min) : 2 rencontres." }),
    ).toBeVisible();
    await expect(screen.getByRole("timer")).toContainText(/\d/, { timeout: REREAD });
    expect(await totalDelaySeconds(slug)).toBe(delayBefore);

    // 6. Saisie des demi-finales : la 1re au score, la 2de à égalité tranchée par la table (mort subite).
    let finals = await publicFinals(slug);
    const bracket = () => finals.categories.find((c) => c.categoryId === categoryId)!;
    const semi = (label: string) => bracket().matches.find((m) => m.label === label)!;
    const card = (label: string) =>
      finalsPanel
        .getByRole("listitem")
        .filter({ has: tp.getByText(new RegExp(`^${escapeRegExp(label)} · `)) })
        .last(); // la carte de la rencontre, pas le bloc de la catégorie qui la contient
    const open = async (label: string) => {
      const c = card(label);
      await c.getByRole("button", { name: /^(Saisir|Détails \/ corriger)$/ }).click();
      return c;
    };
    const s1 = semi("Demi-finale 1");
    const s2 = semi("Demi-finale 2");
    const s1Names: [string, string] = [nameOf(s1.teamA), nameOf(s1.teamB)];
    const s2Names: [string, string] = [nameOf(s2.teamA), nameOf(s2.teamB)];
    const c1 = await open("Demi-finale 1");
    await expect(c1.getByRole("list", { name: "Périodes, Demi-finale 1" }).getByRole("listitem").first()).toContainText(
      "· lancée",
    );
    await enterScore(c1, "Demi-finale 1", 0, "3", "1", s1Names);
    await enterScore(c1, "Demi-finale 1", 1, "2", "0", s1Names);
    await expect(c1).toContainText(`Vainqueur : ${s1Names[0]}.`);
    await c1.getByRole("button", { name: "Terminer la rencontre" }).click();
    await expect(c1.getByRole("status")).toHaveText("Rencontre terminée.");

    const c2 = await open("Demi-finale 2");
    await enterScore(c2, "Demi-finale 2", 0, "1", "1", s2Names);
    await enterScore(c2, "Demi-finale 2", 1, "0", "0", s2Names);
    const tie = c2.getByRole("group", { name: /désignez le vainqueur/ });
    await expect(c2.getByRole("button", { name: "Terminer la rencontre" })).toBeDisabled();
    await tie.getByRole("radio", { name: s2Names[1], exact: true }).check();
    await tie.getByLabel(s2Names[0], { exact: true }).last().fill("3");
    await tie.getByLabel(s2Names[1], { exact: true }).last().fill("4");
    await c2.getByRole("button", { name: "Terminer la rencontre" }).click();
    await expect(c2.getByRole("status")).toHaveText("Rencontre terminée.");

    // 7. Tour suivant rempli : finale (vainqueurs) et petite finale (perdants).
    await expect
      .poll(async () => {
        finals = await publicFinals(slug);
        const f = bracket().matches.find((m) => m.label === "Finale")!;
        return [f.teamA, f.teamB];
      })
      .toEqual([s1.teamA, s2.teamB]);
    const fin = bracket().matches.find((m) => m.label === "Finale")!;
    const third = bracket().matches.find((m) => m.label === "Petite finale")!;
    expect([third.teamA, third.teamB]).toEqual([s1.teamB, s2.teamA]);
    await expect(card("Finale")).toContainText(`${nameOf(fin.teamA)} 0 – 0 ${nameOf(fin.teamB)}`);

    // Période 1 de la finale et de la petite finale lancée à son tour.
    await expect(launchGroup.getByRole("checkbox")).toHaveCount(2);
    await launchGroup.getByRole("button", { name: "Lancer la période" }).click();
    await expect(
      livePanel.getByRole("status").filter({ hasText: "Période lancée (3 min) : 2 rencontres." }),
    ).toBeVisible();

    // 8. Finale et petite finale : gabarit « finale » (2 points au vainqueur, 2 périodes au score).
    const playFinal = async (label: string, m: typeof fin) => {
      const ab: [string, string] = [nameOf(m.teamA), nameOf(m.teamB)];
      const c = await open(label);
      await enterWinnerPoint(c, label, 0, ab[0]);
      await enterWinnerPoint(c, label, 1, ab[1]);
      await enterScore(c, label, 2, "5", "3", ab);
      await enterScore(c, label, 3, "2", "2", ab);
      await expect(c).toContainText(`Cumul : ${ab[0]} 8 – 6 ${ab[1]}`);
      await c.getByRole("button", { name: "Terminer la rencontre" }).click();
      await expect(c.getByRole("status")).toHaveText("Rencontre terminée.");
    };
    await playFinal("Finale", fin);

    // Petite finale : forfait déclaré pour la mauvaise équipe, rencontre rouverte avec motif, puis forfait
    // de la bonne équipe (l'équipe A gagne : même classement que si elle avait joué).
    const thirdNames: [string, string] = [nameOf(third.teamA), nameOf(third.teamB)];
    const c3 = await open("Petite finale");
    await c3.getByRole("button", { name: `Forfait de ${thirdNames[0]}`, exact: true }).click();
    await expect(c3.getByRole("status")).toHaveText(`Forfait de ${thirdNames[0]} enregistré.`);
    const reopenButton = c3.getByRole("button", { name: "Rouvrir la rencontre" });
    await reopenButton.click(); // sans motif : refusé dans la page
    await expect(c3.getByRole("alert")).toContainText("motif de la réouverture");
    await c3.getByLabel(/^Motif de la correction/).fill(`${REASON} (forfait)`);
    await reopenButton.click();
    await expect(c3.getByRole("status")).toHaveText("Rencontre rouverte : terminez-la de nouveau.");
    await expect(reopenButton).toHaveCount(0);
    await c3.getByRole("button", { name: `Forfait de ${thirdNames[1]}`, exact: true }).click();
    await expect(c3.getByRole("status")).toHaveText(`Forfait de ${thirdNames[1]} enregistré.`);
    await expect(c3).toContainText(`Forfait de ${thirdNames[1]}`);
    await expect(categoryBlock.getByRole("heading", { level: 3 })).toHaveText(`${QUALIFIED} · terminée`, {
      timeout: REREAD,
    });
    // Plus rien à lancer, plus d'annulation possible.
    await expect(launchGroup).toHaveCount(0);
    await expect(categoryBlock.getByRole("button", { name: "Annuler la qualification" })).toHaveCount(0);

    // 9. Public : vainqueur sur /finale, classement final (colonne « Place », 1er à 4e) sur /classement.
    const expected = [fin.teamA, fin.teamB, third.teamA, third.teamB].map(nameOf);
    await pub.goto(`/t/${slug}/finale`);
    await expect(pub.getByRole("status").filter({ hasText: "Phase finale terminée." })).toBeVisible({
      timeout: REREAD,
    });
    await expect(pub.getByRole("article", { name: "Finale", exact: true })).toContainText(`${expected[0]} (vainqueur)`);
    await pub.goto(`/t/${slug}/classement`);
    await pub.getByRole("tab", { name: QUALIFIED }).click();
    await expect(pub.getByRole("status").filter({ hasText: "Phase finale terminée." })).toBeVisible({
      timeout: REREAD,
    });
    const finalTable = pub.getByRole("table", { name: `Classement final ${QUALIFIED}` });
    await expect(finalTable.getByRole("columnheader").first()).toHaveText("Place");
    const rows = finalTable.getByRole("row");
    for (const [i, place] of ["1er", "2e", "3e", "4e"].entries()) {
      await expect(
        rows
          .nth(i + 1)
          .getByRole("cell")
          .nth(0),
      ).toHaveText(place);
      await expect(
        rows
          .nth(i + 1)
          .getByRole("cell")
          .nth(1),
        // Nom de l'équipe, suivi éventuellement du nombre de défis réussis (module 8, « ⬢ n »).
      ).toHaveText(new RegExp(`^${expected[i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(⬢ \\d+)?$`));
    }

    // 10. Écran géant : podium final.
    await livePanel.getByRole("button", { name: "Podium" }).click();
    const podium = screen.getByRole("region", { name: "Podium" });
    await expect(podium).toBeVisible({ timeout: REREAD });
    const podiumRows = podium.getByRole("listitem").filter({ hasText: /n° [1-8] / });
    await expect(podiumRows).toHaveCount(3);
    for (const [i, place] of ["1er", "2e", "3e"].entries()) {
      await expect(podiumRows.nth(i)).toContainText(place);
      await expect(podiumRows.nth(i)).toContainText(expected[i]);
    }

    // Aucun motif ni prénom du staff dans le JSON public de la phase finale et les pages.
    const json = JSON.stringify(await publicFinals(slug));
    for (const text of [json, await pub.content(), await screen.content()]) {
      for (const secret of [REASON, "Motifsecret", "Tableprenom"]) expect(text).not.toContain(secret);
    }

    // 11. Mobile : /finale sans défilement horizontal.
    const mobileCtx = await browser.newContext({ ...devices["Pixel 7"] });
    contexts.push(mobileCtx);
    const mobile = await mobileCtx.newPage();
    await mobile.goto(`/t/${slug}/finale`);
    await expect(mobile.getByRole("article", { name: "Finale", exact: true })).toBeVisible({ timeout: REREAD });
    const fits = await mobile.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(fits, "/finale tient dans la largeur d'un téléphone").toBe(true);
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});

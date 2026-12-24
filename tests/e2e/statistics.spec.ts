import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { computeMatchPoints } from "../../src/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES } from "../../src/domain/scoring/rules";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 6b : statistiques, radar, audience, TIPO.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories, 8 ateliers de 4 familles, sans phase
// finale), démarre le tournoi et saisit toutes les rencontres (11-14 ans : une seule victoire, A contre B).
// Table de marque : lancement du tour 2, pause, reprise (pause allongée de 2 min en base, comme
// live.spec.ts). Fiche équipe du chargé : le/la joueur·se de A passe de « Licence » à « TIPO » → numéro
// effacé. Fin du tournoi → onglet Résultats : avertissement TIPO sur la proposition de 11-14 ans. Onglet
// Statistiques : sections, repère « Licences + UFOPASS : 15 / 250 », durée réelle de la journée (durée du
// créneau + 2 min de pause), « Bilan (PDF) » (en-tête %PDF). Visiteur : page du tournoi puis lien
// « Statistiques » → radar (libellés des familles dans le dessin), rang, ateliers, participation ; une
// consultation par page ouverte (2 appels, total du chargé +2). 390 px : page publique et onglet sans
// défilement horizontal.
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORIES = ["11-14 ans (possiblement mixte)", "15-17 ans (possiblement mixte)"];
/** Quatre familles au planning : Classique, Freestyle imposé, Sport-Citoyenneté, Cultures urbaines. */
const ROTATION_ACTIVITIES = [
  "Basket 3c3",
  "Foot à 5",
  "Panna",
  "Breaking",
  "Égalité",
  "Street Golf",
  "Baseball5",
  "Chase Tag",
];
const FAMILY_LABELS = ["Classique", "Freestyle imposé", "Sport-Citoyenneté", "Cultures urbaines"];
const TEAM_COUNT = 16;
const VERSUS = UFOSTREET_DEFAULT_RULES.versus;
const SCORING = { forfeitPoints: 0, forfeitScore: 3 };

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;
const name = (n: number) => `Équipe ${String(n).padStart(2, "0")}`;
/** Même format que l'onglet (« 45 min », « 3 h 05 »). */
const duration = (minutes: number) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;

function env(key: string) {
  const value = process.env[key];
  if (!value) throw new Error(`${key} est requis`);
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
    throw new Error(`statistics.spec refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
};

type DbMatch = {
  id: string;
  round: number | null;
  category: string;
  teams: { id: string; number: number }[];
};

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Statistiques");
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

/**
 * Ateliers (8 en rotation, barème duel), 16 équipes confirmées (8 par catégorie) d'un·e joueur·se
 * chacune (licence avec numéro), sans phase finale.
 */
async function seed(tournamentId: string) {
  const db = serviceClient();
  const { data: cats, error: cErr } = await db
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", tournamentId);
  if (cErr) throw cErr;
  const catId = (l: string) => cats.find((c) => c.label === l)!.id as string;
  const { data: activities, error: aErr } = await db
    .from("activities")
    .select("id, name, default_duration_minutes")
    .is("committee_id", null)
    .in("name", ROTATION_ACTIVITIES);
  if (aErr) throw aErr;
  const w = await db.from("workshops").insert(
    ROTATION_ACTIVITIES.map((n, i) => {
      const a = activities.find((x) => x.name === n)!;
      return {
        tournament_id: tournamentId,
        activity_id: a.id,
        label: n,
        rule: VERSUS,
        duration_minutes: a.default_duration_minutes,
        sort_order: i,
        in_rotation: true,
      };
    }),
  );
  if (w.error) throw w.error;
  const t = await db
    .from("teams")
    .insert(
      Array.from({ length: TEAM_COUNT }, (_, i) => ({
        tournament_id: tournamentId,
        category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
        number: i + 1,
        name: name(i + 1),
        referent_name: `Référent ${i + 1}`,
        referent_email: `stats${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
  if (t.error) throw t.error;
  const p = await db.from("players").insert(
    t.data.map((team) => ({
      team_id: team.id,
      last_name: `Statnom${team.number}`,
      first_name: `Statprenom${team.number}`,
      birth_date: team.number <= 8 ? "2013-05-05" : "2010-05-05",
      gender: team.number % 2 ? "F" : "M",
      street: "1 rue du Test",
      postal_code: "54300",
      city: "Lunéville",
      parental_consent: true,
      image_consent: true,
      affiliation: "licence",
      licence_number: `L-${team.number}`,
    })),
  );
  if (p.error) throw p.error;
  const f = await db.from("tournaments").update({ finals: { ...DEFAULT_FINALS, format: "none" } }).eq("id", tournamentId);
  if (f.error) throw f.error;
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
    const parisTime = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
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

/** Rencontres de rotation du tournoi (équipes dans l'ordre de leur position), tour puis atelier. */
async function matchesOf(tournamentId: string): Promise<DbMatch[]> {
  const db = await localDb();
  try {
    const { rows } = await db.query<DbMatch>(
      `select m.id, m.round, c.label as category,
              json_agg(json_build_object('id', t.id, 'number', t.number) order by mt.position) as teams
         from public.matches m
         join public.workshops w on w.id = m.workshop_id
         join public.tournament_categories c on c.id = m.category_id
         join public.match_teams mt on mt.match_id = m.id
         join public.teams t on t.id = mt.team_id
        where m.tournament_id = $1 and m.phase = 'rotation'
        group by m.id, m.round, w.sort_order, c.label
        order by m.round, w.sort_order`,
      [tournamentId],
    );
    return rows;
  } finally {
    await db.end();
  }
}

/** Saisit des rencontres avec la session du chargé (`save_match_result`, comme la table). */
async function enterResults(matches: { match: DbMatch; scores: [number, number] }[]) {
  const supabase = anonClient();
  const { error: authErr } = await supabase.auth.signInWithPassword({ email: "charge54@test.local", password: E2E_PASSWORD });
  if (authErr) throw authErr;
  for (const { match, scores } of matches) {
    if (match.teams.length !== 2) throw new Error(`rencontre à ${match.teams.length} équipes inattendue`);
    const entries = match.teams.map((t, i) => ({ teamId: t.id, score: scores[i] }));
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
      p_match_id: match.id,
      p_expected_version: 0,
      p_teams: teams,
      p_reason: null,
    });
    if (error) throw new Error(`save_match_result : ${error.message}`);
  }
}

/** Crée l'accès « Table de marque » depuis l'onglet Staff du chargé et renvoie son lien. */
async function createTableLink(page: Page, tournamentId: string) {
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill("Table");
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: "Table de marque" });
  // Expiration explicite (lendemain midi) : celle par défaut peut déjà être passée en soirée (date UTC).
  await page.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
  await page.getByRole("button", { name: "Créer l'accès" }).click();
  const link = page.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
  await expect(link).toBeVisible();
  return (await link.innerText()).trim();
}

async function openStaffLink(browser: Browser, link: string, firstName: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await page.getByLabel("Votre prénom").fill(firstName);
  await page.getByRole("button", { name: "Accéder" }).click();
  await page.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  return { ctx, page };
}

/** La page tient dans la largeur de l'écran : aucun défilement horizontal. */
async function expectNoHorizontalScroll(page: Page, what: string) {
  const fits = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth <= el.clientWidth;
  });
  expect(fits, `${what} tient dans la largeur d'un téléphone (390 px)`).toBe(true);
}

/** Vue étroite le temps d'un contrôle, puis retour à la largeur de bureau. */
async function atPhoneWidth(page: Page, what: string, ready: () => Promise<void>) {
  const before = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await ready();
  await expectNoHorizontalScroll(page, what);
  await page.setViewportSize(before);
}

/**
 * Libellés du radar dans le dessin : boîte de chaque <text> (unités du viewBox, sans transformation)
 * dans le viewBox du <svg>. Renvoie les libellés lus et ceux qui débordent.
 */
async function radarLabels(radar: Locator) {
  return radar.evaluate((svg: SVGSVGElement) => {
    const vb = svg.viewBox.baseVal;
    const texts = [...svg.querySelectorAll("text")];
    const outside = texts
      .map((t) => ({ text: t.textContent ?? "", box: t.getBBox() }))
      .filter(
        ({ box }) =>
          box.x < vb.x - 0.5 ||
          box.y < vb.y - 0.5 ||
          box.x + box.width > vb.x + vb.width + 0.5 ||
          box.y + box.height > vb.y + vb.height + 0.5,
      )
      .map(({ text, box }) => `${text} (${[box.x, box.y, box.width, box.height].map((n) => n.toFixed(1)).join(", ")})`);
    return { labels: texts.map((t) => [...t.querySelectorAll("tspan")].map((s) => s.textContent).join(" ")), outside };
  });
}

/** Total « Consultations des pages publiques » affiché par l'onglet du chargé. */
async function audienceTotal(page: Page) {
  const line = page
    .getByRole("region", { name: "Audience" })
    .locator("p")
    .filter({ hasText: /^Consultations des pages publiques :\s*\d/ });
  await expect(line).toBeVisible({ timeout: 15_000 });
  const text = (await line.textContent()) ?? "";
  return Number(text.replace(/\D/g, ""));
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("statistiques : TIPO, chrono, onglet et bilan, page publique, compteur, 390 px", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    const chargeCtx = await browser.newContext({ acceptDownloads: true });
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;

    // 1. Planning publié (16 équipes), tournoi démarré, toutes les rencontres saisies.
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

    const matches = await matchesOf(tournamentId);
    const younger = matches.filter((m) => m.category === CATEGORIES[0]);
    const older = matches.filter((m) => m.category === CATEGORIES[1]);
    const decisive = younger.find((m) => m.round === 1)!;
    const A = decisive.teams[0];
    await enterResults([
      ...younger.map((m) => ({ match: m, scores: (m === decisive ? [7, 5] : [5, 5]) as [number, number] })),
      ...older.map((m) => ({ match: m, scores: [4, 2] as [number, number] })),
    ]);

    // 2. Table de marque : lancer le tour 1 (premier créneau du jour : sans lui, la journée n'est pas
    // mesurée), puis le tour 2, pause, reprise.
    const tableLink = await createTableLink(charge, tournamentId);
    const table = await openStaffLink(browser, tableLink, "Tableprenom");
    contexts.push(table.ctx);
    const tp = table.page;
    tp.on("dialog", (d) => d.accept());
    await tp.goto("/staff/table");
    const panel = tp.getByRole("region", { name: "Déroulé en direct" });
    await expect(panel.getByText("Aucun créneau lancé")).toBeVisible({ timeout: 15_000 });
    await panel.getByLabel("Créneau à lancer").selectOption("round:1");
    await panel.getByRole("button", { name: "Lancer Tour 1" }).click();
    await expect(panel.getByRole("status").filter({ hasText: "« Tour 1 » lancé." })).toBeVisible();
    await panel.getByLabel("Créneau à lancer").selectOption("round:2");
    await panel.getByRole("button", { name: "Lancer Tour 2" }).click();
    await expect(panel.getByRole("status").filter({ hasText: "« Tour 2 » lancé." })).toBeVisible();
    await panel.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Reprendre", exact: true })).toBeVisible();
    // Pause de 2 min : journal et état du chrono reculés ensemble (voir live.spec.ts).
    const db = await localDb();
    let slotSeconds: number;
    try {
      await db.query(
        `update public.live_state
            set started_at = started_at - interval '2 minutes', paused_at = paused_at - interval '2 minutes'
          where tournament_id = $1 and status = 'paused'`,
        [tournamentId],
      );
      // Tout le journal écrit jusqu'ici (changements de statut compris) : l'ordre des lignes est gardé.
      const { rows } = await db.query<{ kind: string; round: number | null; slot_seconds: number | null }>(
        `update public.live_events set at = at - interval '2 minutes'
          where tournament_id = $1
          returning kind, (slot->>'round')::int as round, (slot->>'slotSeconds')::int as slot_seconds`,
        [tournamentId],
      );
      const kinds = rows.map((r) => r.kind).filter((k) => k !== "status");
      expect(kinds.sort(), "journal : lancements et pause").toEqual(["launch", "launch", "pause"]);
      // Durée réelle : du lancement du tour 1 (quelques secondes avant) à la fin du tour 2, pause comprise.
      slotSeconds = rows.find((r) => r.kind === "launch" && r.round === 2)!.slot_seconds!;
    } finally {
      await db.end();
    }
    await panel.getByRole("button", { name: "Reprendre", exact: true }).click();
    await expect(panel.getByText("En cours", { exact: true })).toBeVisible();

    // 3. Fiche équipe : le/la joueur·se de A passe de « Licence » à « TIPO » → numéro effacé.
    await charge.goto(`${base}/equipes/${A.id}`);
    const sheet = charge.getByRole("form", { name: "Fiche du/de la joueur·se 1" });
    await expect(sheet.getByLabel("Numéro de licence")).toHaveValue(`L-${A.number}`);
    await sheet.getByLabel("Affiliation").selectOption({ label: "TIPO" });
    await sheet.getByRole("button", { name: "Enregistrer le/la joueur·se 1" }).click();
    await charge.waitForURL(/\?ok=1$/);
    await expect(charge.getByRole("form", { name: "Fiche du/de la joueur·se 1" }).getByLabel("Affiliation")).toHaveValue(
      "tipo",
    );
    const { data: tipoPlayer, error: tipoErr } = await serviceClient()
      .from("players")
      .select("affiliation, licence_number")
      .eq("team_id", A.id)
      .single();
    expect(tipoErr).toBeNull();
    expect(tipoPlayer).toEqual({ affiliation: "tipo", licence_number: null });

    // 4. Fin du tournoi → onglet Résultats : avertissement TIPO sur la proposition de 11-14 ans (A).
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Terminer le tournoi / voir les résultats" }).click();
    const confirmEnd = charge
      .getByRole("group", { name: "Terminer le tournoi ?" })
      .getByRole("button", { name: "Terminer le tournoi", exact: true });
    await expect(confirmEnd).toBeEnabled({ timeout: 15_000 });
    await confirmEnd.click();
    await charge.waitForURL(`**${base}/resultats`);
    const qualification = charge.getByRole("region", { name: "Qualification nationale" });
    const youngerRow = qualification
      .getByRole("listitem")
      .filter({ has: charge.getByRole("heading", { name: CATEGORIES[0] }) });
    await expect(youngerRow).toContainText(`Équipe proposée : ${name(A.number)}`, { timeout: 15_000 });
    await expect(youngerRow).toContainText(
      "1 joueur·se en TIPO : licence ou UFOPASS nécessaire pour la finale nationale.",
    );

    // 5. Onglet Statistiques : sections, repère, durée réelle de la journée, audience.
    await charge
      .getByRole("navigation", { name: "Sections du tournoi" })
      .getByRole("link", { name: "Statistiques" })
      .click();
    await charge.waitForURL(`**${base}/statistiques`);
    for (const section of ["Participation", "Sport", "Organisation", "Audience"]) {
      await expect(charge.getByRole("region", { name: section, exact: true })).toBeVisible({ timeout: 15_000 });
    }
    await expect(charge.getByText("Licences + UFOPASS : 15 / 250")).toBeVisible();
    const organisation = charge.getByRole("region", { name: "Organisation", exact: true });
    const dayRow = organisation
      .getByRole("table", { name: "Durée prévue et réelle de chaque journée" })
      .getByRole("row")
      .nth(1);
    // Cellules : Prévue, Réelle, Début – fin, Écart, Pauses, Retards.
    await expect(dayRow.getByRole("cell").nth(1)).toHaveText(duration(Math.round(slotSeconds / 60) + 2));
    await expect(dayRow.getByRole("cell").nth(4)).toHaveText("2 min");
    await expect(organisation).not.toContainText("non disponible");
    const viewsBefore = await audienceTotal(charge);

    // « Bilan (PDF) » : fichier PDF.
    const [download] = await Promise.all([
      charge.waitForEvent("download"),
      charge.getByRole("button", { name: "Bilan (PDF)" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const pdf = await readFile((await download.path())!);
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");

    // 6. Visiteur : page du tournoi puis lien « Statistiques » ; une consultation par page ouverte.
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const visitor = await visitorCtx.newPage();
    let pings = 0;
    const pinged: Promise<unknown>[] = [];
    visitor.on("request", (r) => {
      if (r.url().includes("/rest/v1/rpc/record_page_view")) {
        pings += 1;
        pinged.push(r.response());
      }
    });
    await visitor.goto(`/t/${slug}`);
    await expect.poll(() => pings, { message: "consultation de la page du tournoi" }).toBe(1);
    await visitor.getByRole("link", { name: "Statistiques", exact: true }).first().click();
    await visitor.waitForURL(`**/t/${slug}/statistiques`);
    await expect(visitor.getByRole("heading", { name: "Statistiques", level: 1 })).toBeVisible();
    const radarSection = visitor.getByRole("region", { name: "Radar par équipe" });
    const radar = radarSection.getByRole("img", { name: /^Radar — / });
    const rank = visitor.getByRole("region", { name: "Évolution du rang" }).getByRole("img").first();
    const workshops = visitor.getByRole("region", { name: "Ateliers" });
    await expect(radar).toBeVisible({ timeout: 15_000 });
    await expect(rank).toBeVisible();
    await expect(workshops.getByRole("table")).toBeVisible();
    await expect(visitor.getByRole("region", { name: "Participation" })).toBeVisible();
    await Promise.all(pinged);
    // Un seul appel par page ouverte (aucun second appel d'un effet rejoué), même après un temps.
    await visitor.waitForTimeout(1_500);
    expect(pings, "un appel record_page_view par page ouverte").toBe(2);

    // Radar : un libellé par famille au planning, tous dans le dessin.
    const { labels, outside } = await radarLabels(radar);
    expect(labels.map((l) => l.replace(/- /g, "-")).sort()).toEqual([...FAMILY_LABELS].sort());
    expect(outside, "libellés du radar hors du dessin").toEqual([]);

    // Le total du chargé compte exactement les deux pages ouvertes.
    await charge.reload();
    await expect.poll(() => audienceTotal(charge), { timeout: 15_000 }).toBe(viewsBefore + 2);

    // 7. 390 px : page publique (radar, rang, ateliers) et onglet du chargé sans défilement horizontal.
    await atPhoneWidth(visitor, "page publique des statistiques", async () => {
      await expect(radar).toBeVisible();
      await expect(rank).toBeVisible();
      await expect(workshops).toBeVisible();
      const narrow = await radarLabels(radar);
      expect(narrow.outside, "libellés du radar hors du dessin (390 px)").toEqual([]);
    });
    await atPhoneWidth(charge, "onglet Statistiques", async () => {
      await expect(charge.getByRole("region", { name: "Audience" })).toBeVisible();
      await expect(charge.getByRole("region", { name: "Radar par équipe" }).getByRole("img").first()).toBeVisible();
    });
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});

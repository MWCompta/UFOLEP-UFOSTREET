import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import { Client } from "pg";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { computeMatchPoints } from "../../src/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES } from "../../src/domain/scoring/rules";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 6a : clôture du tournoi.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories, sans phase finale) et démarre le
// tournoi ; onglet « Résultats » introuvable tant que le tournoi n'est pas terminé ; 11-14 ans entièrement
// saisie (une seule victoire, A contre B, tout le reste nul : A proposée d'office), 15-17 ans au tour 1
// seulement. « Terminer le tournoi / voir les résultats » : bouton désactivé tant que l'avertissement se
// calcule (lecture retenue), focus, liste des rencontres manquantes, confirmation → onglet Résultats.
// Page publique : podiums, « Résultats incomplets », sans défilement horizontal à 390 px. Onglet Résultats :
// export « Résultats (Excel) » ; qualification : confirmer A, annuler, confirmer de nouveau (focus après
// chaque action), désigner une équipe de 15-17 ans avec motif → noms sur la page publique ; corriger A–B
// sans motif (refus « Indiquez le motif… »), puis avec motif → nouveau score public, proposition
// recalculée (égalité, « La proposition a changé depuis la confirmation »). 390 px : Infos, page publique
// et onglet Résultats sans défilement horizontal.
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORIES = ["11-14 ans (possiblement mixte)", "15-17 ans (possiblement mixte)"];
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
const VERSUS = UFOSTREET_DEFAULT_RULES.versus;
const SCORING = { forfeitPoints: 0, forfeitScore: 3 };
const REASON = "Feuille de match relue";
const DESIGNATION_REASON = "Désistement de l'équipe proposée";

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
    throw new Error(`closure.spec refuse l'hôte « ${host} » : base locale uniquement.`);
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
  sort: number;
  category: string;
  workshop: string;
  teams: { id: string; number: number }[];
};

const label = (n: number) => `n° ${n} Équipe ${String(n).padStart(2, "0")}`;
const name = (n: number) => `Équipe ${String(n).padStart(2, "0")}`;

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Clôture");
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

/** Ateliers (8 en rotation, barème duel), 16 équipes confirmées (8 par catégorie), sans phase finale. */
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
  const t = await db.from("teams").insert(
    Array.from({ length: TEAM_COUNT }, (_, i) => ({
      tournament_id: tournamentId,
      category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
      number: i + 1,
      name: name(i + 1),
      referent_name: `Référent ${i + 1}`,
      referent_email: `cloture${i + 1}@test.local`,
      status: "confirmed",
      registered_via: "online",
    })),
  );
  if (t.error) throw t.error;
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

/** Rencontres du tournoi (équipes dans l'ordre de leur position), tour puis atelier. */
async function matchesOf(tournamentId: string): Promise<DbMatch[]> {
  const db = await localDb();
  try {
    const { rows } = await db.query<DbMatch>(
      `select m.id, m.round, w.sort_order as sort, c.label as category, w.label as workshop,
              json_agg(json_build_object('id', t.id, 'number', t.number) order by mt.position) as teams
         from public.matches m
         join public.workshops w on w.id = m.workshop_id
         join public.tournament_categories c on c.id = m.category_id
         join public.match_teams mt on mt.match_id = m.id
         join public.teams t on t.id = mt.team_id
        where m.tournament_id = $1 and m.phase = 'rotation'
        group by m.id, m.round, w.sort_order, c.label, w.label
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

/** La page tient dans la largeur de l'écran : aucun défilement horizontal. */
async function expectNoHorizontalScroll(page: Page, what: string) {
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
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

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("clôture : terminer, page publique, exports, qualification nationale, correction avec motif", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const ctx = await browser.newContext({ acceptDownloads: true });
  try {
    const charge = await ctx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;

    // 1. Planning publié (16 équipes), tournoi démarré.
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

    // Onglet « Résultats » : introuvable tant que le tournoi n'est pas terminé.
    // Le rendu en streaming renvoie déjà 200 : on vérifie la page 404 et l'absence de l'onglet.
    await charge.goto(`${base}/resultats`);
    await expect(charge.getByRole("heading", { name: "Page introuvable" })).toBeVisible();
    await expect(charge.getByRole("heading", { name: "Qualification nationale" })).toHaveCount(0);
    await charge.goto(`${base}/infos`);
    await expect(charge.getByRole("navigation", { name: "Sections du tournoi" }).getByRole("link", { name: "Résultats" })).toHaveCount(0);

    // 2. 11-14 ans entièrement saisie : A bat B (7–5) au tour 1, tout le reste nul (5–5) ; 15-17 ans : tour 1.
    const matches = await matchesOf(tournamentId);
    const younger = matches.filter((m) => m.category === CATEGORIES[0]);
    const older = matches.filter((m) => m.category === CATEGORIES[1]);
    const decisive = younger.find((m) => m.round === 1)!;
    const [A, B] = decisive.teams.map((t) => t.number);
    await enterResults([
      ...younger.map((m) => ({ match: m, scores: (m === decisive ? [7, 5] : [5, 5]) as [number, number] })),
      ...older.filter((m) => m.round === 1).map((m) => ({ match: m, scores: [4, 2] as [number, number] })),
    ]);
    const missing = older.filter((m) => m.round !== 1).length;
    expect(missing, "rencontres de 15-17 ans laissées sans résultat").toBeGreaterThan(0);

    // 3. Terminer : bouton désactivé tant que l'avertissement se calcule, focus sur le panneau puis le bouton.
    await charge.goto(`${base}/infos`);
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await charge.route("**/rest/v1/rpc/public_results", async (route) => {
      await held;
      await route.continue();
    });
    await charge.getByRole("button", { name: "Terminer le tournoi / voir les résultats" }).click();
    const panel = charge.getByRole("group", { name: "Terminer le tournoi ?" });
    const confirm = panel.getByRole("button", { name: "Terminer le tournoi", exact: true });
    await expect(panel.getByRole("status")).toHaveText("Chargement…");
    await expect(confirm).toBeDisabled();
    await expect(panel).toBeFocused();
    release();
    await expect(confirm).toBeEnabled();
    await expect(confirm).toBeFocused();
    await charge.unroute("**/rest/v1/rpc/public_results");
    await expect(panel.getByRole("listitem")).toHaveText([
      `${CATEGORIES[1]} : ${missing} ${missing > 1 ? "rencontres" : "rencontre"} sans résultat`,
    ]);
    await atPhoneWidth(charge, "Infos (avertissement de fin)", () => expect(panel).toBeVisible());
    await confirm.click();
    await charge.waitForURL(`**${base}/resultats`);
    await expect(charge.getByRole("heading", { name: "Résultats", exact: true })).toBeVisible();
    await atPhoneWidth(charge, "Infos (tournoi terminé)", async () => {
      await charge.goto(`${base}/infos`);
      await expect(charge.getByText("Statut actuel :")).toContainText("Terminé");
    });

    // 4. Page publique : podiums, « Résultats incomplets » pour 15-17 ans, 390 px.
    const visitor = await ctx.newPage();
    await visitor.goto(`/t/${slug}`);
    const podiums = visitor.getByRole("region", { name: "Podiums" });
    await expect(podiums.getByRole("heading", { name: CATEGORIES[0] })).toBeVisible({ timeout: 15_000 });
    await expect(podiums.getByRole("heading", { name: CATEGORIES[1] })).toBeVisible();
    await expect(podiums.getByText("Résultats incomplets")).toHaveCount(1);
    await expect(podiums.getByRole("listitem").filter({ hasText: label(A) })).toContainText("1er");
    await atPhoneWidth(visitor, "page publique des résultats", () => expect(podiums).toBeVisible());

    // 5. Onglet Résultats : export « Résultats (Excel) », 390 px.
    await charge.goto(`${base}/resultats`);
    const qualification = charge.getByRole("region", { name: "Qualification nationale" });
    const category = (l: string) =>
      qualification.getByRole("listitem").filter({ has: charge.getByRole("heading", { name: l }) });
    await expect(category(CATEGORIES[0])).toContainText(`Équipe proposée : ${name(A)}`, { timeout: 15_000 });
    await atPhoneWidth(charge, "onglet Résultats", () => expect(qualification).toBeVisible());
    const [download] = await Promise.all([
      charge.waitForEvent("download"),
      charge.getByRole("button", { name: "Résultats (Excel)" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`resultats-${slug}.xlsx`);
    const file = await readFile((await download.path())!);
    expect(file.byteLength).toBeGreaterThan(1000);
    expect(file.subarray(0, 2).toString()).toBe("PK");
    const results = new ExcelJS.Workbook();
    await results.xlsx.load(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
    expect(results.worksheets[0].getImages(), "logos UFOLEP et UFOLEP 54").toHaveLength(2);

    // 6. Qualification : confirmer A, annuler, confirmer de nouveau ; le focus revient sur un bouton.
    const younger1 = category(CATEGORIES[0]);
    await younger1.getByRole("button", { name: "Confirmer" }).click();
    await expect(younger1).toContainText(`Qualifiée : ${name(A)} (proposition confirmée)`);
    await expect(younger1.getByRole("button", { name: "Désigner une autre équipe" })).toBeFocused();
    await younger1.getByRole("button", { name: "Annuler la confirmation" }).click();
    await expect(younger1).toContainText("Aucune équipe confirmée.");
    await expect(younger1.getByRole("button", { name: "Confirmer" })).toBeFocused();
    await younger1.getByRole("button", { name: "Confirmer" }).click();
    await expect(younger1).toContainText(`Qualifiée : ${name(A)} (proposition confirmée)`);

    // 15-17 ans incomplète : aucune proposition ; désignation avec motif.
    const older1 = category(CATEGORIES[1]);
    await expect(older1).toContainText("Résultats incomplets");
    await older1.getByRole("button", { name: "Désigner une équipe" }).click();
    await expect(older1.getByLabel("Équipe désignée")).toBeFocused();
    await older1.getByLabel("Équipe désignée").selectOption({ label: name(9) });
    await older1.getByLabel("Motif (obligatoire)").fill(DESIGNATION_REASON);
    await older1.getByRole("button", { name: "Désigner", exact: true }).click();
    await expect(older1).toContainText(`Qualifiée : ${name(9)} (désignée)`);
    await expect(older1).toContainText(`Motif : ${DESIGNATION_REASON}`);
    await expect(older1.getByRole("button", { name: "Désigner une équipe" })).toBeFocused();

    await visitor.reload();
    const qualified = visitor.getByRole("region", { name: "Qualifiées pour la finale nationale" });
    await expect(qualified.getByRole("listitem")).toHaveText([
      `${CATEGORIES[0]} : ${name(A)}`,
      `${CATEGORIES[1]} : ${name(9)}`,
    ]);
    await expect(visitor.getByText(DESIGNATION_REASON)).toHaveCount(0);

    // 7. Corriger A–B (7–5 → 6–6) : sans motif, refus ; avec motif, enregistré.
    const correction = charge.getByRole("region", { name: "Corriger un score" });
    const select = correction.getByLabel("Rencontre préliminaire");
    // A et B peuvent se rencontrer deux fois : la rencontre du tour 1, sur son atelier.
    const option = select.getByRole("option", { name: `Tour 1 · ${decisive.workshop} · ${label(A)} – ${label(B)}`, exact: true });
    await select.selectOption((await option.getAttribute("value"))!);
    const entry = correction.getByRole("article");
    await expect(entry.getByLabel(`Score de ${label(A)}`)).toHaveValue("7");
    await entry.getByLabel(`Score de ${label(A)}`).fill("6");
    await entry.getByLabel(`Score de ${label(B)}`).fill("6");
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("alert")).toHaveText("Indiquez le motif de la correction.");
    await entry.getByLabel("Motif de la correction (obligatoire)").fill(REASON);
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("status")).toHaveText("Résultat enregistré ✓");

    // Propositions recalculées : égalité à la 1re place, la confirmation de A reste, écart signalé.
    await expect(younger1).toContainText("Égalité à la 1re place : désignez l'équipe", { timeout: 15_000 });
    await expect(younger1).toContainText("La proposition a changé depuis la confirmation");
    await expect(younger1).toContainText(`Qualifiée : ${name(A)} (proposition confirmée)`);

    // Page publique : nouveau score, sans motif.
    await visitor.reload();
    await visitor.getByRole("tab", { name: "Tous les scores" }).click();
    // Rencontre du tour 1 sur l'atelier de A–B (une seule par tour et par atelier).
    const round1 = visitor
      .getByRole("tabpanel")
      .locator("div")
      .filter({ has: visitor.getByRole("heading", { name: "Tour 1", exact: true }) });
    const item = round1
      .getByRole("listitem")
      .filter({ has: visitor.getByText(new RegExp(`(^| · )${escapeRegExp(decisive.workshop)}$`)) });
    await expect(item.getByRole("listitem")).toHaveText([
      new RegExp(`${escapeRegExp(name(A))}\\s*6$`),
      new RegExp(`${escapeRegExp(name(B))}\\s*6$`),
    ]);
    await expect(visitor.getByText(REASON)).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

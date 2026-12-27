import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  devices,
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";
import type { Client } from "pg";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { computeMatchPoints } from "../../src/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES } from "../../src/domain/scoring/rules";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { toParisIso } from "../../src/domain/schedule/timeline";
import { defaultSettings } from "../../src/domain/tournament/settings";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login, serviceClient } from "../e2e/helpers";

// Module 9 : captures de la présentation aux partenaires, sur des données de démonstration.
// Base LOCALE seulement : refus de démarrer si l'adresse Supabase n'est pas locale ; `localDb` (aides
// des e2e) refuse de même tout autre hôte Postgres. Rien de réel : équipes aux
// noms fictifs, joueur·ses aux prénoms et noms inventés (jamais affichés publiquement), tournois
// « UFOSTREET Démo ». Mise en place reprise des e2e (gamification, résultats, direct, saison) :
// - tournoi du jour, 16 équipes (2 catégories), 8 ateliers, planning publié puis décalé pour que le
//   tour 4 ait commencé il y a 30 s, tournoi démarré, résultats des tours 1 à 3 saisis, tour 4 lancé
//   par la table de marque (écran géant en marche) ;
// - sept tournois terminés plus tôt dans la saison, dans plusieurs départements, où des joueur·ses
//   du tournoi du jour sont déjà venu·es (badges de fidélité).
// Pas de capture de la page Saison : elle affiche des chiffres de participation, exclus de la
// présentation.
// Les tournois de démonstration ont un slug `e2e-…` : supprimés avant et après (base locale propre).
test.describe.configure({ mode: "serial", retries: 0 });

const OUT = path.join(process.cwd(), "docs", "documents", "captures");
const DAY = 86_400_000;
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
const slugOf = (name: string) => `e2e-demo-${name}-${Math.random().toString(36).slice(2, 6)}`;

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
const VERSUS = UFOSTREET_DEFAULT_RULES.versus;
const SCORING = { forfeitPoints: 0, forfeitScore: 3 };
/** Tour en cours au moment des captures ; les tours précédents ont leurs résultats. */
const CURRENT_ROUND = 4;
const STAFF_WORKSHOP = "Basket 3c3";

/** Noms d'équipes fictifs : 1 à 8 en 11-14 ans, 9 à 16 en 15-17 ans. */
const TEAM_NAMES = [
  "Les Comètes",
  "Street Lions",
  "Les Fusées",
  "Les Ouragans",
  "Team Bitume",
  "Les Éclairs",
  "Les Zèbres",
  "Les Pirates du Parc",
  "Urban Wolves",
  "Les Météores",
  "Rooftop Crew",
  "Les Titans",
  "Les Faucons",
  "Les Tornades",
  "Les Boss du Square",
  "Les Panthères",
];

/** Prénoms et noms inventés : chaque personne a un couple unique et une date de naissance unique. */
const FIRST = ["Lina", "Noé", "Inès", "Malo", "Jade", "Ilyes", "Léna", "Timéo", "Zélie", "Sohan"];
const LAST = [
  "Brasdor",
  "Quillevan",
  "Morvanec",
  "Faublanc",
  "Tallorin",
  "Vennardel",
  "Kerbrasse",
  "Duchalmet",
  "Ravelois",
  "Pontiveau",
  "Marbeuil",
  "Gastinoux",
  "Lorvennec",
  "Saulteray",
  "Bellanvic",
  "Corvadel",
  "Hautemine",
  "Joubrelin",
  "Nivolet",
  "Ursanval",
  "Ombrelac",
  "Pelvadour",
  "Rocamblin",
  "Vauclerc",
  "Tremazan",
  "Fenoliard",
  "Garmondel",
  "Issaurel",
  "Lambrevin",
  "Merdavon",
  "Orbessac",
  "Quintavel",
];
const AFFILIATIONS = ["licence", "ufopass", "none", "licence", "tipo"] as const;

type Person = {
  first: string;
  last: string;
  birth: string;
  gender: "F" | "M";
  affiliation: (typeof AFFILIATIONS)[number];
  postalCode: string;
  city: string;
};

/** Personne n° i : nom unique, naissance unique (2010–2016), genre et affiliation variés. */
function person(i: number, postalCode: string, city: string): Person {
  const birth = new Date(Date.UTC(2010, 0, 3) + i * 7 * DAY).toISOString().slice(0, 10);
  return {
    first: FIRST[i % FIRST.length],
    last: LAST[Math.floor(i / FIRST.length) % LAST.length],
    birth,
    gender: i % 2 === 0 ? "F" : "M",
    affiliation: AFFILIATIONS[i % AFFILIATIONS.length],
    postalCode,
    city,
  };
}

/** Tournois terminés de la saison (vue nationale) : département, ville, communes des joueur·ses. */
const SEASON_TOURNAMENTS = [
  {
    code: "54",
    name: "Lunéville",
    towns: [
      ["54300", "Lunéville"],
      ["54300", "Moncel-lès-Lunéville"],
    ],
  },
  {
    code: "57",
    name: "Metz",
    towns: [
      ["57000", "Metz"],
      ["57070", "Metz"],
      ["57050", "Le Ban-Saint-Martin"],
    ],
  },
  {
    code: "88",
    name: "Épinal",
    towns: [
      ["88000", "Épinal"],
      ["88150", "Thaon-les-Vosges"],
    ],
  },
  {
    code: "54",
    name: "Nancy",
    towns: [
      ["54000", "Nancy"],
      ["54500", "Vandœuvre-lès-Nancy"],
    ],
  },
  {
    code: "67",
    name: "Strasbourg",
    towns: [
      ["67100", "Strasbourg"],
      ["67200", "Strasbourg"],
    ],
  },
  {
    code: "55",
    name: "Verdun",
    towns: [
      ["55100", "Verdun"],
      ["55100", "Belleville-sur-Meuse"],
    ],
  },
  {
    code: "51",
    name: "Reims",
    towns: [
      ["51100", "Reims"],
      ["51450", "Bétheny"],
    ],
  },
] as const;

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} est requis`);
  return value;
}

const anonClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: {
    dayIndex: number;
    kind: string;
    round: number | null;
    start: string;
    end: string;
  }[];
};

const MOBILE: BrowserContextOptions = {
  ...devices["Pixel 7"],
  deviceScaleFactor: 2,
};
const SCREEN: BrowserContextOptions = {
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
};

/** Fait défiler la page pour que `target` soit à `margin` px du haut (contenu utile, pas l'en-tête). */
async function scrollTo(target: Locator, margin = 16) {
  await target.evaluate((el, m) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - m), margin);
}

/** Noms de famille des joueur·ses de démonstration : aucun ne doit figurer sur une capture. */
const PLAYER_SURNAMES = new Set(LAST);

async function capture(page: Page, name: string, { cutFooter = true }: { cutFooter?: boolean } = {}) {
  await page.evaluate(() => document.fonts.ready);
  const text = await page.locator("body").innerText();
  for (const last of PLAYER_SURNAMES) expect(text, `${name} : aucun nom de joueur·se`).not.toContain(last);
  const fits = await page.evaluate(() => {
    const el = document.scrollingElement ?? document.documentElement;
    return el.scrollWidth <= el.clientWidth;
  });
  expect(fits, `${name} : aucun défilement horizontal`).toBe(true);
  // Pied de page du site visible en bas de l'écran (pages courtes) : coupé de la capture.
  const viewport = page.viewportSize()!;
  const footer = page.locator("footer").last();
  const top = (await footer.count()) > 0 ? await footer.evaluate((el) => el.getBoundingClientRect().top) : Infinity;
  const clip =
    cutFooter && top < viewport.height ? { x: 0, y: 0, width: viewport.width, height: Math.floor(top) } : undefined;
  await page.screenshot({ path: path.join(OUT, name), animations: "disabled", caret: "hide", clip });
}

/** Tournoi du jour créé par l'interface (chargé·e du 54), avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("UFOSTREET Démo");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(0));
  await page.getByLabel("Lieu", { exact: true }).fill("Parc des sports");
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

async function insertPlayers(db: Client, teamId: string, players: Person[]) {
  for (const p of players) {
    await db.query(
      `insert into public.players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
         parental_consent, image_consent, affiliation)
       values ($1, $2, $3, $4, $5, '1 rue de la Démo', $6, $7, true, true, $8)`,
      [teamId, p.last, p.first, p.birth, p.gender, p.postalCode, p.city, p.affiliation],
    );
  }
}

/**
 * Ateliers (8 en rotation, barème duel), 16 équipes confirmées de 4 joueur·ses, sans phase finale.
 * Renvoie les joueur·ses de chaque équipe (index 0 = équipe n° 1).
 */
async function seedTournamentOfTheDay(db: Client, tournamentId: string) {
  const sb = serviceClient();
  const { data: cats, error: cErr } = await sb
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", tournamentId);
  if (cErr) throw cErr;
  const catId = (label: string) => cats.find((c) => c.label === label)!.id as string;
  const { data: activities, error: aErr } = await sb
    .from("activities")
    .select("id, name, default_duration_minutes")
    .is("committee_id", null)
    .in("name", ROTATION_ACTIVITIES);
  if (aErr) throw aErr;
  const w = await sb.from("workshops").insert(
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
  const t = await sb
    .from("teams")
    .insert(
      TEAM_NAMES.map((name, i) => ({
        tournament_id: tournamentId,
        category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
        number: i + 1,
        name,
        referent_name: `Référent démo ${i + 1}`,
        referent_email: `demo${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
  if (t.error) throw t.error;
  const f = await sb
    .from("tournaments")
    .update({ finals: { ...DEFAULT_FINALS, format: "none" } })
    .eq("id", tournamentId);
  if (f.error) throw f.error;

  // Personnes 0 à 299 : les 11-14 ans (nés 2013 et après) pour les équipes 1 à 8, les autres pour 9 à 16.
  const pool = Array.from({ length: 300 }, (_, i) => person(i, "54300", "Lunéville"));
  const younger = pool.filter((p) => p.birth >= "2013-01-01" && p.birth < "2016-01-01");
  const older = pool.filter((p) => p.birth >= "2010-01-01" && p.birth < "2013-01-01");
  const rosters: Person[][] = [];
  for (let n = 1; n <= 16; n++) {
    const source = n <= 8 ? younger : older;
    const k = (n - 1) % 8;
    rosters.push(source.slice(k * 4, k * 4 + 4));
  }
  for (const team of t.data) await insertPlayers(db, team.id as string, rosters[(team.number as number) - 1]);
  return { rosters, used: new Set(rosters.flat().map((p) => p.birth)), pool };
}

/**
 * Tournois terminés de la saison, un par entrée de SEASON_TOURNAMENTS, 8 équipes présentes de 4.
 * Des joueur·ses du tournoi du jour y sont déjà venu·es (badges de fidélité), certain·es deux fois ;
 * d'autres reviennent d'un tournoi de la saison à l'autre (fidélisation).
 */
async function seedSeason(db: Client, day: Awaited<ReturnType<typeof seedTournamentOfTheDay>>) {
  const one = async <T>(sql: string) => (await db.query(sql)).rows[0] as T;
  const program = await one<{ id: string }>("select id from public.programs where slug = 'ufostreet'");
  const season = await one<{ id: string; starts_on: string }>(
    "select id, to_char(starts_on, 'YYYY-MM-DD') starts_on from public.seasons where is_current",
  );
  // Dates réparties entre le début de la saison et la veille.
  const first = Math.max(Date.parse(season.starts_on) + 7 * DAY, Date.now() - 100 * DAY);
  const span = Date.now() - DAY - first;
  // Joueur·ses du tournoi du jour déjà venu·es : 2 par équipe des équipes 1 à 4 et 9 à 12.
  const returning = [0, 1, 2, 3, 8, 9, 10, 11].flatMap((k) => day.rosters[k].slice(0, 2));
  const fresh = day.pool.filter((p) => !day.used.has(p.birth));
  let next = 0;
  const rosters: Person[][] = [];
  for (const [index, s] of SEASON_TOURNAMENTS.entries()) {
    const startsOn = new Date(first + (span * index) / (SEASON_TOURNAMENTS.length - 1)).toISOString().slice(0, 10);
    const committee = await db.query<{ id: string }>("select id from public.committees where code = $1", [s.code]);
    const t = await db.query<{ id: string }>(
      `insert into public.tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on,
         ends_on, location, status, settings, finals)
       values ($1, $2, $3, $4, $5, 'rdv', $6, $6, 'Parc des sports', 'finished', $7, $8) returning id`,
      [
        committee.rows[0].id,
        program.id,
        season.id,
        slugOf(String(index)),
        `UFOSTREET Démo ${s.name}`,
        startsOn,
        { ...defaultSettings("rdv"), nationalQualifier: false },
        DEFAULT_FINALS,
      ],
    );
    const category = await db.query<{ id: string }>(
      "insert into public.tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
      [t.rows[0].id],
    );
    const roster: Person[] = [];
    // Tournois 2, 4 et 6 : 8 joueur·ses du tournoi du jour (les mêmes aux tournois 2 et 6).
    if (index === 1 || index === 5) roster.push(...returning.slice(0, 8));
    if (index === 3) roster.push(...returning.slice(8, 16));
    // Tournois 5 et 7 : 6 joueur·ses d'un tournoi précédent de la saison.
    if (index === 4) roster.push(...rosters[0].slice(10, 16));
    if (index === 6) roster.push(...rosters[2].slice(10, 16));
    while (roster.length < 32) {
      const [postalCode, city] = s.towns[next % s.towns.length];
      roster.push({ ...fresh[next++], postalCode, city });
    }
    rosters.push(roster);
    for (let n = 1; n <= 8; n++) {
      const team = await db.query<{ id: string }>(
        `insert into public.teams (tournament_id, category_id, number, name, referent_name, referent_email, status,
           registered_via)
         values ($1, $2, $3, $4, 'Référent démo', 'saison-demo@test.local', $5, $6) returning id`,
        [
          t.rows[0].id,
          category.rows[0].id,
          n,
          `Équipe démo ${n}`,
          n === 8 && index % 3 === 0 ? "forfeit" : "present",
          n % 3 === 0 ? "onsite" : "online",
        ],
      );
      await insertPlayers(db, team.rows[0].id, roster.slice((n - 1) * 4, n * 4));
    }
  }
}

/**
 * Décale l'instantané publié (comme results.spec) pour que le tour `round` ait commencé il y a 30 à
 * 90 s, d'un nombre entier de minutes. Les horaires sont réécrits comme l'application les écrit :
 * heure de Paris avec son décalage (`toParisIso`), que les pages affichent telle quelle.
 */
async function startRoundNow(db: Client, tournamentId: string, round: number) {
  const { rows } = await db.query<{ snapshot: Snap }>(
    "select published_snapshot as snapshot from public.schedules where tournament_id = $1",
    [tournamentId],
  );
  const snapshot = rows[0].snapshot;
  const target = snapshot.timeline.find((e) => e.kind === "round" && e.round === round);
  if (!target) throw new Error(`le planning n'a pas de tour ${round}`);
  const offset = Math.round((Date.now() - 30_000 - Date.parse(target.start)) / 60_000) * 60_000;
  const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });
  const parisClock = new Intl.DateTimeFormat("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/Paris",
  });
  const toParis = (ms: number) => {
    const parts = parisClock.formatToParts(new Date(ms));
    const part = (type: string) => Number(parts.find((x) => x.type === type)!.value);
    return toParisIso(parisDate.format(new Date(ms)), part("hour") * 60 + part("minute"));
  };
  const shift = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shift);
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          ["start", "end", "plannedAt"].includes(k) && typeof v === "string"
            ? toParis(Date.parse(v) + offset)
            : shift(v),
        ]),
      );
    return value;
  };
  const shifted = shift(snapshot) as Snap;
  const started = Date.parse(shifted.timeline.find((e) => e.kind === "round" && e.round === round)!.start);
  expect(Date.now() - started, `tour ${round} commencé il y a moins de 2 min`).toBeLessThan(120_000);
  expect(Date.now() - started, `tour ${round} déjà commencé`).toBeGreaterThan(0);
  for (const d of shifted.days) {
    const firstEntry = shifted.timeline.find((e) => e.dayIndex === d.dayIndex);
    if (!firstEntry) continue;
    d.date = parisDate.format(new Date(firstEntry.start));
    d.startTime = firstEntry.start.slice(11, 16);
  }
  await db.query("update public.schedules set published_snapshot = $2 where tournament_id = $1", [
    tournamentId,
    JSON.stringify(shifted),
  ]);
}

/** Résultats de toutes les rencontres des tours avant `round`, saisis par le chargé (scores variés). */
async function enterResults(db: Client, tournamentId: string, round: number) {
  const { rows: matches } = await db.query<{
    id: string;
    round: number;
    teams: string[];
    numbers: number[];
  }>(
    `select m.id, m.round, json_agg(mt.team_id order by mt.position) as teams,
            json_agg(t.number order by mt.position) as numbers
       from public.matches m
       join public.match_teams mt on mt.match_id = m.id
       join public.teams t on t.id = mt.team_id
      where m.tournament_id = $1 and m.phase = 'rotation' and m.round < $2
      group by m.id
      order by m.round, m.id`,
    [tournamentId, round],
  );
  expect(matches.length, "rencontres des tours déjà joués").toBeGreaterThan(0);
  const supabase = anonClient();
  const { error: authErr } = await supabase.auth.signInWithPassword({
    email: "charge54@test.local",
    password: E2E_PASSWORD,
  });
  if (authErr) throw authErr;
  for (const [i, match] of matches.entries()) {
    // Les Comètes (n° 1) et Urban Wolves (n° 9) gagnent tout (défis réussis) ; ailleurs, victoires
    // partagées et quelques nuls.
    const leader = match.numbers.findIndex((n) => n === 1 || n === 9);
    const draw = leader < 0 && i % 6 === 3;
    const winner = leader >= 0 ? leader : i % 2;
    const entries = match.teams.map((teamId, j) => ({
      teamId,
      score: draw ? 2 : j === winner ? 3 + (i % 4) : 1 + (i % 3),
    }));
    const points = computeMatchPoints(VERSUS, entries, SCORING);
    const { error } = await supabase.rpc("save_match_result", {
      p_match_id: match.id,
      p_expected_version: 0,
      p_teams: entries.map((e, j) => ({
        teamId: e.teamId,
        score: e.score,
        success: null,
        place: null,
        winner: null,
        forfeit: false,
        card: null,
        coachDuelWon: null,
        points: points[j].points,
        outcome: points[j].outcome,
        goalsFor: points[j].goalsFor,
        goalsAgainst: points[j].goalsAgainst,
      })),
      p_reason: null,
    });
    if (error) throw new Error(`save_match_result : ${error.message}`);
  }
}

/** Accès staff créé depuis l'onglet Staff (comme results.spec), lien renvoyé. */
async function createStaffLink(
  page: Page,
  tournamentId: string,
  label: string,
  role: string,
  workshop?: string,
  previous?: string,
) {
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill(label);
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: role });
  if (workshop) await page.getByRole("checkbox", { name: workshop, exact: true }).check();
  await page.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
  await page.getByRole("button", { name: "Créer l'accès" }).click();
  const link = page.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
  await expect(link).toBeVisible();
  if (previous) await expect(link).not.toHaveText(previous);
  return (await link.innerText()).trim();
}

async function openStaffLink(browser: Browser, link: string, name: string, options: BrowserContextOptions = {}) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  await page.goto(link);
  await page.waitForURL((url) => url.pathname === "/staff/acces" && url.hash === "");
  await page.getByLabel("Votre prénom").fill(name);
  await page.getByRole("button", { name: "Accéder" }).click();
  await page.waitForURL((url) => url.pathname === "/staff" && url.hash === "");
  return { ctx, page };
}

/** Refuse toute adresse Supabase qui n'est pas locale (`.env.local` vise le projet de production). */
function assertLocalSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error("captures.spec : NEXT_PUBLIC_SUPABASE_URL est requis (Supabase local).");
  const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(
      `captures.spec refuse l'adresse Supabase « ${host} » : base locale uniquement ` +
        "(chargez les variables de l'environnement local avant de lancer les captures).",
    );
  }
}

test.beforeAll(async () => {
  // Avant toute écriture : clé service et clé publique visent la même adresse, vérifiée ici.
  assertLocalSupabase();
  await deleteE2eTournaments();
  await mkdir(OUT, { recursive: true });
});

test.afterAll(async () => {
  await deleteE2eTournaments();
});

test("captures de démonstration pour la présentation aux partenaires", async ({ browser }) => {
  test.setTimeout(420_000);
  const slug = slugOf("jour");
  const db = await localDb("captures.spec");
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    // 1. Tournoi du jour, saison et planning publié.
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    const day = await seedTournamentOfTheDay(db, tournamentId);
    await seedSeason(db, day);
    const base = `/espace/tournois/${tournamentId}`;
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

    // 2. Tour 4 commencé, tournoi démarré, tours 1 à 3 joués.
    await startRoundNow(db, tournamentId, CURRENT_ROUND);
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();
    await enterResults(db, tournamentId, CURRENT_ROUND);

    // 3. Staff : animation du basket (saisie) et table de marque, qui lance le tour en cours.
    const scorerLink = await createStaffLink(
      charge,
      tournamentId,
      "Animation basket",
      "Saisie des scores",
      STAFF_WORKSHOP,
    );
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque", undefined, scorerLink);
    const table = await openStaffLink(browser, tableLink, "Camille");
    contexts.push(table.ctx);
    table.page.on("dialog", (d) => d.accept());
    await table.page.goto("/staff/table");
    const panel = table.page.getByRole("region", { name: "Déroulé en direct" });
    await expect(panel.getByLabel("Créneau à lancer")).toBeVisible({
      timeout: 15_000,
    });
    await panel.getByLabel("Créneau à lancer").selectOption(`round:${CURRENT_ROUND}`);
    await panel.getByRole("button", { name: `Lancer Tour ${CURRENT_ROUND}` }).click();
    await expect(panel.getByRole("status").filter({ hasText: `« Tour ${CURRENT_ROUND} » lancé.` })).toBeVisible();

    // 4. Public sur téléphone : classement, planning, page d'équipe (défis et badge).
    const visitorCtx = await browser.newContext(MOBILE);
    contexts.push(visitorCtx);
    const visitor = await visitorCtx.newPage();
    await visitor.goto(`/t/${slug}/classement`);
    const leaderRow = visitor.getByRole("row").filter({ hasText: "n° 1 Les Comètes" });
    await expect(leaderRow.getByRole("group", { name: /badges? de fidélité/ })).toBeVisible({ timeout: 20_000 });
    await expect(visitor.getByRole("img", { name: /défis? réussis?/ }).first()).toBeVisible({ timeout: 20_000 });
    await scrollTo(visitor.getByRole("heading", { name: "Classement", level: 1 }));
    await capture(visitor, "classement-public-mobile.png");

    const planning = await visitorCtx.newPage();
    await planning.goto(`/t/${slug}/planning`);
    await expect(planning.getByText(`Tour ${CURRENT_ROUND}`).first()).toBeVisible({ timeout: 20_000 });
    await scrollTo(planning.getByRole("timer").first());
    await capture(planning, "planning-public-mobile.png");

    const team = await visitorCtx.newPage();
    await team.goto(`/t/${slug}/equipe/1`);
    const challenges = team.getByRole("heading", { name: "Défis", exact: true }).locator("..");
    await expect(challenges.getByRole("listitem").getByRole("img").first()).toBeVisible({ timeout: 20_000 });
    await expect(challenges.locator('[data-state="won"]').first()).toBeAttached({
      timeout: 20_000,
    });
    await scrollTo(team.getByRole("heading", { name: /^Équipe n° 1/, level: 1 }));
    await capture(team, "equipe-defis-mobile.png");

    // 5. Écran géant (16:9) : tour en cours, classement de la première catégorie.
    const screenCtx = await browser.newContext(SCREEN);
    contexts.push(screenCtx);
    const screen = await screenCtx.newPage();
    await screen.goto(`/t/${slug}/ecran`);
    await expect(screen.getByRole("timer")).toContainText(`Tour ${CURRENT_ROUND}`, { timeout: 20_000 });
    await expect(screen.getByText("Les Comètes").first()).toBeVisible({
      timeout: 20_000,
    });
    await capture(screen, "ecran-geant.png", { cutFooter: false });

    // 6. Saisie des scores sur téléphone : la rencontre en cours, score tapé, points calculés.
    const scorer = await openStaffLink(browser, scorerLink, "Sacha", MOBILE);
    contexts.push(scorer.ctx);
    await scorer.page.goto("/staff/saisie");
    const entry = scorer.page.getByRole("region", { name: "En cours" }).getByRole("article").first();
    const scoreInputs = entry.getByLabel(/^Score de /);
    await expect(scoreInputs.first()).toBeVisible({ timeout: 20_000 });
    await scoreInputs.nth(0).fill("7");
    await scoreInputs.nth(1).fill("5");
    await expect(entry.getByText(/→ .* pts/)).toBeVisible();
    await scrollTo(scorer.page.getByRole("heading", { name: "Saisie des résultats" }));
    await capture(scorer.page, "saisie-staff-mobile.png");
  } finally {
    for (const c of contexts.reverse()) await c.close();
    await db.end();
  }
});

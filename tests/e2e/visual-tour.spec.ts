import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { defaultSettings } from "../../src/domain/tournament/settings";
import {
  deleteE2eTournaments,
  forceTournamentSlug,
  localDb,
  login,
  serviceClient,
} from "./helpers";

// Module 7 : tour visuel des pages clés (accueil, page publique, classement, connexion, Mon espace,
// création, équipes, saison, administration) à 1280 px et à 320 px : aucun défilement horizontal, les
// deux logos UFOLEP dans le bandeau, le bas de page. En impression : bandeau, en-tête et bas de page
// masqués. Badges de fidélité (liste d'équipes du chargé) : le SVG animé est masqué sous
// `prefers-reduced-motion: reduce` et à l'impression, le SVG fixe le remplace. Écran géant à 1280×720 :
// la page de classement de 10 équipes (12 dans la catégorie) tient sans débordement.
// Données : un tournoi publié (12 équipes, une catégorie, 6 ateliers, planning publié par l'interface)
// et trois tournois terminés posés en base où est déjà venu un joueur de l'équipe 01 (badge « 3 »).
test.describe.configure({ mode: "serial", retries: 0 });

const CATEGORY = "11-14 ans (possiblement mixte)";
const ROTATION_ACTIVITIES = [
  "Basket 3c3",
  "Foot à 5",
  "Panna",
  "Breaking",
  "Double Dutch",
  "Street Golf",
];
const TEAM_COUNT = 12;
const LOYAL = { last: "Fidèlenom", first: "Revient", birth: "2012-05-05" };
const BADGE = "3 UFOSTREET déjà faits";
const UFOLEP_ALTS = ["UFOLEP", "UFOLEP Meurthe-et-Moselle"];
const WIDTHS = [1280, 320] as const;

const isoDay = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-tour-${Math.random().toString(36).slice(2, 8)}`;

let slug = "";
let tournamentId = "";

/** Ateliers en rotation, 12 équipes confirmées dans la catégorie, un joueur fidèle dans l'équipe 01. */
async function seedTeams(id: string) {
  const db = serviceClient();
  const { data: cats, error: cErr } = await db
    .from("tournament_categories")
    .select("id")
    .eq("tournament_id", id);
  if (cErr) throw cErr;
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
        tournament_id: id,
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
  const t = await db
    .from("teams")
    .insert(
      Array.from({ length: TEAM_COUNT }, (_, i) => ({
        tournament_id: id,
        category_id: cats[0].id,
        number: i + 1,
        name: `Équipe ${String(i + 1).padStart(2, "0")}`,
        referent_name: `Référent ${i + 1}`,
        referent_email: `tour${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
  if (t.error) throw t.error;
  const p = await db.from("players").insert({
    team_id: t.data.find((x) => x.number === 1)!.id,
    last_name: LOYAL.last,
    first_name: LOYAL.first,
    birth_date: LOYAL.birth,
    street: "1 rue du Test",
    postal_code: "54300",
    city: "Lunéville",
    parental_consent: true,
    image_consent: true,
  });
  if (p.error) throw p.error;
}

/** Trois tournois terminés (54, saison en cours) où le joueur fidèle était présent. */
async function seedPastTournaments() {
  const db = await localDb("visual-tour.spec");
  try {
    const one = async <T>(sql: string) => (await db.query(sql)).rows[0] as T;
    const program = await one<{ id: string }>(
      "select id from public.programs where slug = 'ufostreet'",
    );
    const season = await one<{ id: string }>(
      "select id from public.seasons where is_current",
    );
    const c54 = await one<{ id: string }>(
      "select id from public.committees where code = '54'",
    );
    for (let i = 1; i <= 3; i++) {
      const t = await db.query<{ id: string }>(
        `insert into public.tournaments (committee_id, program_id, season_id, slug, name, event_type, starts_on,
           ends_on, location, status, settings, finals)
         values ($1, $2, $3, $4, $5, 'rdv', $6, $6, 'Gymnase', 'finished', $7, $8) returning id`,
        [
          c54.id,
          program.id,
          season.id,
          randomSlug(),
          `E2E Tour passé ${i}`,
          isoDay(-10 * i),
          { ...defaultSettings("rdv"), nationalQualifier: false },
          DEFAULT_FINALS,
        ],
      );
      const cat = await db.query<{ id: string }>(
        "insert into public.tournament_categories (tournament_id, label, sort_order) values ($1, 'Mixte', 0) returning id",
        [t.rows[0].id],
      );
      const team = await db.query<{ id: string }>(
        `insert into public.teams (tournament_id, category_id, number, name, referent_name, referent_email, status,
           registered_via)
         values ($1, $2, 1, 'Équipe passée', 'Sam Durand', 'tour-passe@test.local', 'present', 'online') returning id`,
        [t.rows[0].id, cat.rows[0].id],
      );
      await db.query(
        `insert into public.players (team_id, last_name, first_name, birth_date, gender, street, postal_code, city,
           parental_consent, image_consent, affiliation)
         values ($1, $2, $3, $4, 'M', '1 rue du Test', '54300', 'Lunéville', true, true, 'none')`,
        [team.rows[0].id, LOYAL.last, LOYAL.first, LOYAL.birth],
      );
    }
  } finally {
    await db.end();
  }
}

/** Tournoi publié par l'interface : création, catégorie, équipes, inscriptions ouvertes, planning publié. */
async function createPublishedTournament(page: Page) {
  page.on("dialog", (d) => d.accept());
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Tour visuel");
  await page.getByLabel("Début", { exact: true }).fill(isoDay(3));
  await page.getByLabel("Fin", { exact: true }).fill(isoDay(3));
  await page.getByLabel("Lieu", { exact: true }).fill("Gymnase de Lunéville");
  await page.getByRole("radio", { name: "Non", exact: true }).check();
  await page.getByRole("button", { name: "Créer le tournoi" }).click();
  await page.waitForURL(/\/espace\/tournois\/[0-9a-f-]{36}\/infos/);
  tournamentId = /tournois\/([0-9a-f-]{36})\//.exec(page.url())![1];
  await forceTournamentSlug(tournamentId, slug);
  const base = `/espace/tournois/${tournamentId}`;
  await page.goto(`${base}/categories`);
  await page.getByLabel(CATEGORY).check();
  await page.getByRole("button", { name: "Enregistrer la sélection" }).click();
  await expect(
    page.getByRole("list").filter({ hasText: /nés \d{4}–\d{4}/ }),
  ).toBeVisible();
  await seedTeams(tournamentId);
  await page.goto(`${base}/infos`);
  await page
    .getByRole("button", { name: "Passer à « Inscriptions ouvertes »" })
    .click();
  await expect(page.getByText("Statut actuel :")).toContainText(
    "Inscriptions ouvertes",
  );
  await page.goto(`${base}/planning`);
  for (let i = 0; i < 2; i++)
    await page.getByRole("button", { name: "Suivant" }).click();
  await page.getByRole("button", { name: "Générer" }).click();
  await expect(
    page.getByRole("heading", { name: "Grille de rotation" }),
  ).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Planning" }).getByRole("status"),
  ).toHaveText("Enregistré (révision 1).");
  await page
    .getByRole("button", { name: "Publier le planning (version 1)" })
    .click();
  await expect(
    page.getByRole("region", { name: "Publication" }).getByRole("status"),
  ).toContainText("Version 1 publiée le");
}

/** Pages du tour, par profil (null : visiteur) ; `ready` : contenu attendu avant de mesurer. */
const tour = (): {
  who: string | null;
  path: string;
  name: string;
  ready?: (page: Page) => Locator;
}[] => [
  { who: null, path: "/", name: "accueil" },
  { who: null, path: `/t/${slug}`, name: "page publique" },
  {
    who: null,
    path: `/t/${slug}/classement`,
    name: "classement",
    ready: (page) => page.getByRole("row").filter({ hasText: "Équipe 01" }),
  },
  { who: null, path: "/connexion", name: "connexion" },
  { who: "charge54@test.local", path: "/espace", name: "Mon espace" },
  {
    who: "charge54@test.local",
    path: "/espace/tournois/nouveau",
    name: "création",
  },
  {
    who: "charge54@test.local",
    path: `/espace/tournois/${tournamentId}/equipes`,
    name: "équipes",
    ready: (page) => page.getByRole("link", { name: "Équipe 01", exact: true }),
  },
  { who: "charge54@test.local", path: "/espace/saison", name: "saison" },
  {
    who: "architecte@test.local",
    path: "/admin/demandes",
    name: "administration",
  },
];

async function newSession(
  browser: Browser,
  who: string | null,
  opts: Parameters<Browser["newContext"]>[0] = {},
) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  if (who) await login(page, who);
  return { ctx, page };
}

/** Bandeau des logos (LogoBand) ; le bas de page porte aussi des logos UFOLEP de même texte alternatif. */
const logoBand = (page: Page) => page.getByTestId("logo-band");

const horizontalOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(180_000);
  await deleteE2eTournaments();
  slug = randomSlug();
  await seedPastTournaments();
  const { ctx, page } = await newSession(browser, "charge54@test.local");
  try {
    await createPublishedTournament(page);
  } finally {
    await ctx.close();
  }
});

test.afterAll(async () => {
  await deleteE2eTournaments();
});

test("pages clés à 1280 et 320 px : pas de défilement horizontal, logos UFOLEP, bas de page ; impression", async ({
  browser,
}) => {
  test.setTimeout(240_000);
  for (const who of [null, "charge54@test.local", "architecte@test.local"]) {
    const { ctx, page } = await newSession(browser, who);
    try {
      for (const stop of tour().filter((s) => s.who === who)) {
        for (const width of WIDTHS) {
          await page.setViewportSize({
            width,
            height: width === 320 ? 640 : 800,
          });
          await page.emulateMedia({ media: "screen" });
          const response = await page.goto(stop.path);
          expect(response?.status(), `${stop.name} répond`).toBe(200);
          const where = `${stop.name} à ${width} px`;
          // Contenu en flux (Suspense) : mesurer la page finie, pas l'attente « Chargement… ».
          await expect(
            page.getByText("Chargement…", { exact: true }),
            `${where} : chargée`,
          ).toHaveCount(0);
          await expect(
            page.getByRole("heading", { level: 1 }).first(),
            `${where} : titre`,
          ).toBeVisible();
          if (stop.ready)
            await expect(stop.ready(page), `${where} : contenu`).toBeVisible();
          for (const alt of UFOLEP_ALTS) {
            await expect(
              logoBand(page).getByRole("img", { name: alt, exact: true }),
              `${where} : logo ${alt}`,
            ).toBeVisible();
          }
          await expect(
            page.getByRole("banner"),
            `${where} : en-tête`,
          ).toBeVisible();
          await expect(
            page.getByRole("contentinfo"),
            `${where} : bas de page`,
          ).toBeVisible();
          expect(
            await horizontalOverflow(page),
            `${where} : défilement horizontal (px)`,
          ).toBeLessThanOrEqual(0);

          if (width === 1280) {
            await page.emulateMedia({ media: "print" });
            for (const alt of UFOLEP_ALTS) {
              await expect(
                logoBand(page).getByRole("img", { name: alt, exact: true }),
                `${stop.name}, impression : ${alt}`,
              ).toBeHidden();
            }
            await expect(
              page.locator("header").first(),
              `${stop.name}, impression : en-tête`,
            ).toBeHidden();
            await expect(
              page.locator("footer").first(),
              `${stop.name}, impression : bas de page`,
            ).toBeHidden();
          }
        }
      }
    } finally {
      await ctx.close();
    }
  }
});

test("badges : SVG animé à l'écran, SVG fixe sous « réduire les animations » et à l'impression", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const path = `/espace/tournois/${tournamentId}/equipes`;
  const animated = "svg.badge-anim";
  const staticSvg = "svg:not(.badge-anim)";

  const normal = await newSession(browser, "charge54@test.local");
  try {
    await normal.page.goto(path);
    const badge = normal.page.getByRole("img", { name: BADGE, exact: true });
    await expect(badge).toBeVisible();
    await expect(badge.locator(animated)).toBeVisible();
    await expect(badge.locator(staticSvg)).toBeHidden();
    // Impression : aucun badge animé visible sur la page.
    await normal.page.emulateMedia({ media: "print" });
    await expect(badge.locator(staticSvg)).toBeVisible();
    for (const svg of await normal.page.locator(animated).all())
      await expect(svg).toBeHidden();
  } finally {
    await normal.ctx.close();
  }

  const reduced = await newSession(browser, "charge54@test.local", {
    reducedMotion: "reduce",
  });
  try {
    await reduced.page.goto(path);
    const badge = reduced.page.getByRole("img", { name: BADGE, exact: true });
    await expect(badge).toBeVisible();
    await expect(badge.locator(staticSvg)).toBeVisible();
    const all = reduced.page.locator(animated);
    expect(await all.count(), "badges présents sur la page").toBeGreaterThan(0);
    for (const svg of await all.all()) await expect(svg).toBeHidden();
  } finally {
    await reduced.ctx.close();
  }
});

test("écran géant à 1280×720 : 10 lignes de classement sans débordement, logos UFOLEP", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const { ctx, page } = await newSession(browser, null, {
    viewport: { width: 1280, height: 720 },
  });
  try {
    await page.goto(`/t/${slug}/ecran`);
    const standings = page.getByRole("region", { name: /^Classement / });
    await expect(standings).toBeVisible({ timeout: 20_000 });
    await expect(standings.getByRole("heading")).toContainText("1/2");
    await expect(standings.locator("tbody tr")).toHaveCount(10);
    for (const alt of UFOLEP_ALTS) {
      await expect(
        logoBand(page).getByRole("img", { name: alt, exact: true }),
        `écran : logo ${alt}`,
      ).toBeVisible();
    }
    const m = await page.evaluate(() => {
      const main = document.querySelector("main")!.getBoundingClientRect();
      const table = document
        .querySelector("main table")!
        .getBoundingClientRect();
      // La racine de l'écran est fixe et `overflow-hidden` : le débordement se lit sur la zone <main>.
      const zone = document.querySelector("main")!;
      return {
        tableBottom: table.bottom,
        tableRight: table.right,
        mainBottom: main.bottom,
        mainRight: main.right,
        overflowX: zone.scrollWidth - zone.clientWidth,
        overflowY: zone.scrollHeight - zone.clientHeight,
      };
    });
    expect(
      m.tableBottom,
      "dernière ligne au-dessus du bas de la zone",
    ).toBeLessThanOrEqual(m.mainBottom);
    expect(m.tableRight, "tableau dans la largeur").toBeLessThanOrEqual(
      m.mainRight,
    );
    expect(m.mainBottom, "zone dans la fenêtre").toBeLessThanOrEqual(720);
    expect(m.overflowX, "défilement horizontal").toBeLessThanOrEqual(0);
    expect(m.overflowY, "défilement vertical").toBeLessThanOrEqual(0);
  } finally {
    await ctx.close();
  }
});

import { createClient } from "@supabase/supabase-js";
import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { Client } from "pg";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Recalcul de la suite du planning, tournoi commencé.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories) et démarre le tournoi ; la table
// lance les tours 1 et 2 et saisit un duel de chacun ; l'accueil inscrit une équipe sur place et déclare
// le forfait d'une autre → bandeau (sans défilement horizontal sur un téléphone), confirmation,
// recalcul, « Valider et publier » → la table saisit le tour 3 aussitôt ; les pages publiques montrent
// l'équipe ajoutée à partir du tour 3 (aucun point de repos pour les tours 1 et 2) et l'équipe forfait
// jusqu'au tour 2.
//
// Horloge : même installation que live.spec.ts — l'instantané publié est décalé (connexion directe
// locale). Un nouveau décalage est nécessaire après le recalcul, qui republie les horaires enregistrés.
test.describe.configure({ mode: "serial", retries: 0 });
// Un élément introuvable échoue vite, avec son nom, au lieu d'épuiser le délai du parcours.
test.use({ actionTimeout: 30_000 });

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
/** Équipe inscrite sur place (première catégorie) et équipe forfait (seconde catégorie). */
const ADDED = "Les Loups";
const FORFEIT = "Équipe 16";
/** Atelier en duel chiffré, saisi à la table (de préférence). */
const ENTRY_WORKSHOP = "Basket 3c3";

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

/** Connexion directe à la base locale (même garde-fou que deleteE2eTournaments). */
async function localDb() {
  const connectionString = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, "");
  if (host.includes("supabase.co") || !["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`schedule-rest.spec refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
  teams: { teamId: string; fromRound?: number }[];
  matches: {
    phase: string;
    round: number | null;
    workshopLabel: string;
    categoryLabel: string;
    teams: { number: number | null; name: string }[];
  }[];
};

const teamLabel = (t: { number: number | null; name: string }) => `n° ${t.number} ${t.name}`;

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Recalcul");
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

/** Ateliers (8 en rotation), 16 équipes confirmées (8 par catégorie), posés en base. */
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
  const t = await db
    .from("teams")
    .insert(
      Array.from({ length: TEAM_COUNT }, (_, i) => ({
        tournament_id: tournamentId,
        category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
        number: i + 1,
        name: `Équipe ${String(i + 1).padStart(2, "0")}`,
        referent_name: `Référent ${i + 1}`,
        referent_email: `recalcul${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    );
  if (t.error) throw t.error;
}

/**
 * Décale tous les horaires de l'instantané publié pour que le tour `round` ait commencé il y a 30 s
 * (l'instantané publié n'est jamais modifiable par l'application).
 */
async function startRoundNow(tournamentId: string, round: number) {
  const client = await localDb();
  try {
    const { rows } = await client.query<{ snapshot: Snap }>(
      "select published_snapshot as snapshot from public.schedules where tournament_id = $1",
      [tournamentId],
    );
    const snapshot = rows[0].snapshot;
    const entry = snapshot.timeline.find((e) => e.kind === "round" && e.round === round)!;
    const offset = Date.now() - 30_000 - Date.parse(entry.start);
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
    // Date et heure de début de chaque jour : celles de sa première entrée décalée (heure de Paris).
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
 * Crée un accès staff depuis l'onglet Staff du chargé et renvoie son lien. `previous` : lien créé juste
 * avant, que la page peut encore afficher un instant (cookie d'affichage effacé après coup).
 */
async function createStaffLink(
  page: Page,
  tournamentId: string,
  label: string,
  role: string,
  opts: { workshop?: string; previous?: string } = {},
) {
  const { workshop, previous } = opts;
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill(label);
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: role });
  if (workshop) await page.getByRole("checkbox", { name: workshop, exact: true }).check();
  // Expiration explicite (lendemain midi) : celle par défaut peut déjà être passée en soirée (date UTC).
  await page.getByLabel("Expiration (heure de Paris)").fill(`${isoDay(1)}T12:00`);
  await page.getByRole("button", { name: "Créer l'accès" }).click();
  const link = page.getByRole("region", { name: "Nouvel accès" }).getByTestId("staff-link");
  await expect(link).toBeVisible();
  if (previous) await expect(link).not.toHaveText(previous);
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

/** Ligne d'une équipe dans le tableau de classement public (cellules : #, Équipe, Pts, J, V-N-D, Diff). */
const standingRow = (page: Page, label: string) =>
  page.getByRole("row").filter({
    has: page.getByRole("cell", { name: new RegExp(`^${escapeRegExp(label)}\\s*(forfait)?$`) }),
  });

/** Planning publié, lu comme le public. */
async function publishedSnapshot(slug: string) {
  const anon = createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await anon.rpc("public_schedule", { p_slug: slug });
  expect(error).toBeNull();
  return data.snapshot as Snap;
}

/** Rencontres d'un tour, sous une forme comparable d'une version à l'autre. */
const roundMatches = (snap: Snap, round: number) =>
  snap.matches
    .filter((m) => m.phase === "rotation" && m.round === round)
    .map((m) => `${m.workshopLabel} : ${m.teams.map(teamLabel).sort().join(" / ")}`)
    .sort();

/**
 * Saisit 3–1 à la table pour un duel du tour (page de la table ouverte) : celui de l'atelier de saisie,
 * sinon (atelier libre ce tour-là, possible après le recalcul : catégories à effectif impair) le premier
 * duel du tour par ordre d'atelier. Tous les ateliers de la rotation sont des duels chiffrés.
 */
async function enterAtTable(page: Page, snap: Snap, round: number) {
  const duels = snap.matches
    .filter((m) => m.phase === "rotation" && m.round === round && m.teams.length === 2)
    .sort((x, y) => x.workshopLabel.localeCompare(y.workshopLabel));
  const match = duels.find((m) => m.workshopLabel === ENTRY_WORKSHOP) ?? duels[0];
  if (!match) throw new Error(`Aucun duel au tour ${round} du planning publié`);
  const [a, b] = match.teams.map(teamLabel);
  const name = new RegExp(
    `^Tour ${round} · ${escapeRegExp(match.workshopLabel)} · ${escapeRegExp(`${a} contre ${b}`)} : `,
  );
  await page.getByRole("button", { name }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(`Score de ${a}`, { exact: true }).fill("3");
  await dialog.getByLabel(`Score de ${b}`, { exact: true }).fill("1");
  await dialog.getByRole("button", { name: "Valider" }).click();
  await expect(dialog.getByRole("status")).toContainText("Enregistré ✓");
  await dialog.getByRole("button", { name: "Fermer" }).click();
  await expect(dialog).toHaveCount(0);
  return match;
}

/** Inscription sur place de l'équipe ajoutée (formulaire de l'accueil, 5 joueur·ses). */
async function addOnsiteTeam(page: Page) {
  // L'autocomplétion d'adresse appelle data.geopf.fr depuis le navigateur : jamais de dépendance réseau.
  await page.route("**://data.geopf.fr/**", (route) =>
    route.fulfill({ json: { type: "FeatureCollection", features: [] } }),
  );
  await page.getByText("Inscrire une équipe sur place").click();
  await page.getByLabel("Nom de l'équipe").fill(ADDED);
  await page.getByLabel("Catégorie").selectOption({ label: CATEGORIES[0] });
  await page.getByLabel("Nom et prénom", { exact: true }).fill("Référent Loups");
  await page.getByLabel("Adresse e-mail").fill("loups@test.local");
  await page.getByLabel(/^Téléphone/).fill("0612345678");
  for (let i = 1; i <= 5; i++) {
    const player = page.getByRole("group", { name: `Joueur·se ${i}`, exact: true });
    await player.getByLabel("Nom", { exact: true }).fill(`Loup${i}`);
    await player.getByLabel("Prénom", { exact: true }).fill(`Joueur${i}`);
    await player.getByLabel("Date de naissance").fill("2014-05-12");
    await player.getByLabel("Voie").fill("rue des Tests");
    await player.getByLabel("Code postal").fill("54300");
    await player.getByLabel("Ville").fill("Lunéville");
    await player.getByLabel(/Autorisation parentale/).check();
    await player.getByLabel(/Droit à l'image/).check();
  }
  await page.getByLabel(/J'atteste détenir l'autorisation écrite du responsable légal/).check();
  await page.getByRole("button", { name: "Envoyer l'inscription" }).click();
  await expect(page.getByRole("heading", { name: "Inscription enregistrée" })).toBeVisible();
}

/** Le bandeau tient dans la largeur d'un téléphone : ni la page ni lui ne débordent. */
async function expectBannerFitsPhone(browser: Browser, path: string) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"] });
  try {
    const page = await ctx.newPage();
    await login(page, "charge54@test.local");
    await page.goto(path);
    const banner = page.getByRole("region", { name: /^La liste des équipes a changé/ });
    await expect(banner).toBeVisible();
    await expect(banner.getByRole("button", { name: "Recalculer la suite du planning" })).toBeVisible();
    const width = devices["Pixel 7"].viewport.width;
    const box = (await banner.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  } finally {
    await ctx.close();
  }
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("recalcul de la suite pendant le tournoi : équipe ajoutée, forfait, publication", async ({ browser }) => {
  test.setTimeout(420_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    // 1. Le chargé publie le planning et démarre le tournoi.
    const chargeCtx = await browser.newContext();
    contexts.push(chargeCtx);
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    await seed(tournamentId);
    const base = `/espace/tournois/${tournamentId}`;
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Passer à « Inscriptions ouvertes »" }).click();
    await expect(charge.getByText("Statut actuel :")).toContainText("Inscriptions ouvertes");
    await charge.goto(`${base}/planning`);
    for (let i = 0; i < 2; i++) await charge.getByRole("button", { name: "Suivant" }).click();
    await charge.getByRole("button", { name: "Générer" }).click();
    await expect(charge.getByRole("heading", { name: "Grille de rotation" })).toBeVisible({ timeout: 60_000 });
    await charge.getByRole("button", { name: "Enregistrer", exact: true }).click();
    const planning = charge.getByRole("region", { name: "Planning", exact: true });
    const publication = charge.getByRole("region", { name: "Publication" });
    await expect(planning.getByRole("status")).toHaveText("Enregistré (révision 1).");
    await charge.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    await expect(publication.getByRole("status")).toContainText("Version 1 publiée le");
    await startRoundNow(tournamentId, 2);
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();
    const before = await publishedSnapshot(slug);
    const totalRounds = before.timeline.filter((e) => e.kind === "round").length;

    const receptionLink = await createStaffLink(charge, tournamentId, "Accueil", "Accueil / inscriptions sur place");
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque", {
      previous: receptionLink,
    });

    // 2. Table de marque : tours 1 et 2 lancés, un duel saisi à chacun.
    const table = await openStaffLink(browser, tableLink, "Tableprenom");
    contexts.push(table.ctx);
    const tp = table.page;
    tp.on("dialog", (d) => d.accept());
    await tp.goto("/staff/table");
    const panel = tp.getByRole("region", { name: "Déroulé en direct" });
    const entered: Snap["matches"] = [];
    for (const round of [1, 2]) {
      await panel.getByLabel("Créneau à lancer").selectOption(`round:${round}`);
      await panel.getByRole("button", { name: `Lancer Tour ${round}` }).click();
      await expect(panel.getByRole("status").filter({ hasText: `« Tour ${round} » lancé.` })).toBeVisible();
      entered.push(await enterAtTable(tp, before, round));
    }

    // 3. Accueil : inscription sur place puis forfait, avec le rappel de recalcul.
    const reception = await openStaffLink(browser, receptionLink, "Accueilprenom");
    contexts.push(reception.ctx);
    const rp = reception.page;
    const reminder = rp.getByText("Le planning doit être recalculé : prévenez le ou la chargé·e du tournoi");
    await addOnsiteTeam(rp);
    await expect(reminder).toBeVisible();
    await rp.goto("/staff");
    await rp.getByRole("button", { name: `Forfait : ${FORFEIT}` }).click();
    await expect(reminder).toBeVisible();

    const { data: added, error: addedErr } = await serviceClient()
      .from("teams")
      .select("id, number")
      .eq("tournament_id", tournamentId)
      .eq("name", ADDED)
      .single();
    expect(addedErr).toBeNull();
    const addedLabel = teamLabel({ number: added!.number as number, name: ADDED });

    // 4. Chargé : bandeau (téléphone compris), confirmation, recalcul, publication.
    await expectBannerFitsPhone(browser, `${base}/planning`);
    await charge.goto(`${base}/planning`);
    const banner = charge.getByRole("region", { name: /^La liste des équipes a changé/ });
    await expect(banner).toContainText(
      "La liste des équipes a changé depuis le planning : 1 équipe ajoutée, 1 forfait.",
    );
    await banner.getByRole("button", { name: "Recalculer la suite du planning" }).click();
    const confirmation = charge.getByRole("dialog", { name: "Recalculer la suite du planning" });
    await expect(confirmation).toContainText(
      `Les tours 3 à ${totalRounds} vont changer pour toutes les équipes : prévenez-les (écran, annonce).`,
    );
    await expect(confirmation.getByRole("listitem").filter({ hasText: ADDED })).toHaveText(
      `${addedLabel} (${CATEGORIES[0]}) : jouera ${totalRounds - 2} tours sur ${totalRounds}, part avec un handicap au classement.`,
    );
    await expect(confirmation.getByRole("listitem").filter({ hasText: `(${CATEGORIES[1]})` })).toHaveText(
      `n° 16 ${FORFEIT} (${CATEGORIES[1]}) : forfait.`,
    );
    await confirmation.getByRole("button", { name: "Recalculer", exact: true }).click();
    const publish = charge.getByRole("button", { name: "Valider et publier" });
    await expect(publish).toBeEnabled({ timeout: 60_000 });
    await expect(charge.getByRole("button", { name: "Enregistrer", exact: true })).toHaveCount(0);
    await publish.click();
    await expect(planning.getByRole("status")).toHaveText("Enregistré (révision 2).");
    await expect(publication.getByRole("status")).toContainText("Version 2 publiée le");
    await expect(banner).toHaveCount(0);

    // Tours commencés inchangés, équipe ajoutée à partir du tour 3, forfait retiré.
    const after = await publishedSnapshot(slug);
    for (const round of [1, 2]) expect(roundMatches(after, round)).toEqual(roundMatches(before, round));
    expect(after.teams.find((t) => t.teamId === added!.id)?.fromRound).toBe(3);

    // 5. La table n'est pas bloquée : saisie du tour 3 aussitôt après la publication.
    // Le classement est d'abord lu : l'équipe ajoutée n'a pas encore joué, tours 1 et 2 terminés.
    await startRoundNow(tournamentId, 3);
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const pub = await visitorCtx.newPage();
    await pub.goto(`/t/${slug}/classement`);
    // Résultats lus (le vainqueur 3–1 du tour 1 a ses points) avant de juger les zéros de l'équipe ajoutée.
    const first = entered[0];
    await pub.getByRole("tab", { name: first.categoryLabel }).click();
    await expect(standingRow(pub, teamLabel(first.teams[0])).getByRole("cell").nth(3)).not.toHaveText("0");
    await pub.getByRole("tab", { name: CATEGORIES[0] }).click();
    const addedRow = standingRow(pub, addedLabel);
    await expect(addedRow.getByRole("cell").nth(2)).toHaveText("0");
    await expect(addedRow.getByRole("cell").nth(3)).toHaveText("0");

    await tp.goto("/staff/table");
    await enterAtTable(tp, after, 3);

    // 6. Planning public : grille des tours.
    await pub.goto(`/t/${slug}/planning`);
    const roundRow = (round: number) =>
      pub.getByRole("row").filter({ has: pub.getByRole("rowheader", { name: new RegExp(`Tour ${round}$`) }) });
    let addedRounds = 0;
    for (let round = 1; round <= totalRounds; round++) {
      await expect(roundRow(round)).toHaveCount(1);
      const text = await roundRow(round).innerText();
      if (round <= 2) {
        expect(text).not.toContain(ADDED);
        expect(text).toContain(FORFEIT);
      } else {
        expect(text).not.toContain(FORFEIT);
        if (text.includes(ADDED)) addedRounds++;
      }
    }
    // 9 équipes pour 8 ateliers : l'équipe ajoutée peut se reposer, mais joue la plupart des tours.
    expect(addedRounds).toBeGreaterThanOrEqual(totalRounds - 4);
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});

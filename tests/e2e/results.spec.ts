import { createClient } from "@supabase/supabase-js";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { Client } from "pg";
import { deleteE2eTournaments, forceTournamentSlug, login } from "./helpers";

// Module 4a : saisie des résultats, table de marque et classement public en direct.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories) et démarre le tournoi ;
// un·e animateur·rice (lien « Saisie des scores » limité à un atelier) saisit puis corrige un duel ;
// la table de marque saisit un autre atelier avec Double point, déclare un forfait de journée,
// coche 11 Story et corrige après le délai (motif exigé) ; deux onglets saisissent la même rencontre
// (conflit) ; aucune donnée de joueur·se, aucun motif ni auteur dans les pages et le JSON publics.
//
// Horloge : les délais sont calculés par la base (now()) à partir des horaires de l'instantané publié.
// Plutôt que d'attendre ou de simuler l'heure du navigateur (sans effet sur la base), la mise en place
// décale tous les horaires de l'instantané publié (clé service, connexion directe locale) pour que le
// tour 2 ait commencé il y a 30 s : les rencontres du tour 1 sont hors délai (début du tour 2 passé),
// celles du tour 2 dans le délai (jusqu'au début du tour 3, au moins 10 min plus tard).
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
/** Identité d'un·e joueur·se de l'équipe 1 : jamais publique. */
const PLAYER = { last: "Zorglubnom", first: "Quentinprenom" };
/** Prénoms du staff (auteurs des saisies) et motif de correction : jamais publics. */
const SCORER_NAME = "Scorerprenom";
const TABLE_NAME = "Tableprenom";
const REASON = "Motifsecret inversion des scores";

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

type Snap = {
  days: { dayIndex: number; date: string; startTime: string }[];
  timeline: { dayIndex: number; kind: string; round: number | null; start: string; end: string }[];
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
  await page.getByLabel("Nom du tournoi").fill("E2E Résultats");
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

/** Ateliers (8 en rotation), 16 équipes confirmées (8 par catégorie) et un·e joueur·se, posés en base. */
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
        referent_email: `resultats${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
  if (t.error) throw t.error;
  const p = await db.from("players").insert({
    team_id: t.data.find((x) => x.number === 1)!.id,
    last_name: PLAYER.last,
    first_name: PLAYER.first,
    birth_date: "2014-05-05",
    street: "1 rue du Test",
    postal_code: "54300",
    city: "Lunéville",
    parental_consent: true,
    image_consent: true,
  });
  if (p.error) throw p.error;
}

/**
 * Décale tous les horaires de l'instantané publié pour que le tour 2 ait commencé il y a 30 s.
 * Connexion directe à la base locale (même garde-fou que deleteE2eTournaments) : l'instantané
 * publié n'est jamais modifiable par l'application.
 */
async function startRoundTwoNow(tournamentId: string) {
  const connectionString = process.env.E2E_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
  const host = new URL(connectionString).hostname.replace(/^\[|\]$/g, "");
  if (host.includes("supabase.co") || !["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error(`startRoundTwoNow refuse l'hôte « ${host} » : base locale uniquement.`);
  }
  const client = new Client({ connectionString });
  await client.connect();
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
  workshop?: string,
  previous?: string,
) {
  await page.goto(`/espace/tournois/${tournamentId}/staff`);
  await page.getByLabel(/^Libellé/).fill(label);
  await page.getByRole("combobox", { name: "Rôle" }).selectOption({ label: role });
  if (workshop) await page.getByRole("checkbox", { name: workshop, exact: true }).check();
  // Expiration explicite (lendemain midi, au plus tard permis) : celle par défaut, fin du jour heure de Paris,
  // peut déjà être passée quand le test tourne en soirée (date UTC).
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

async function expectStanding(row: Locator, cells: { points?: string; diff?: string }, timeout = 12_000) {
  if (cells.points !== undefined) await expect(row.getByRole("cell").nth(2)).toHaveText(cells.points, { timeout });
  if (cells.diff !== undefined) await expect(row.getByRole("cell").nth(5)).toHaveText(cells.diff, { timeout });
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

test("saisie, table de marque, conflit et classement public en direct", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const contexts: { close: () => Promise<void> }[] = [];
  try {
    // 1. Le chargé publie le planning (16 équipes, 2 catégories).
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
    await expect(charge.getByRole("region", { name: "Planning" }).getByRole("status")).toHaveText(
      "Enregistré (révision 1).",
    );
    await charge.getByRole("button", { name: "Publier le planning (version 1)" }).click();
    await expect(charge.getByRole("region", { name: "Publication" }).getByRole("status")).toContainText(
      "Version 1 publiée le",
    );

    // Horloge : le tour 2 commence maintenant (voir l'en-tête du fichier).
    await startRoundTwoNow(tournamentId);
    const { data: published, error: pubErr } = await anonClient().rpc("public_schedule", { p_slug: slug });
    expect(pubErr).toBeNull();
    const snap = published.snapshot as Snap;
    // Duel de l'animateur·rice : rencontre du tour 2 (en cours) sur son atelier.
    const duel = snap.matches.find((m) => m.phase === "rotation" && m.round === 2 && m.workshopLabel === "Basket 3c3")!;
    const [A, B] = duel.teams.map(teamLabel);
    // Rencontre du tour 1 pour la table : autre atelier, 11-14 ans (l'équipe 16, forfait de journée, est en
    // 15-17 ans), équipes distinctes du duel : ses points restent prévisibles. Au pire, le duel occupe deux
    // rencontres du tour 1 et l'atelier Basket une troisième : il en reste une des quatre de la catégorie.
    const duelNumbers = duel.teams.map((t) => t.number);
    const late = snap.matches.find(
      (m) =>
        m.phase === "rotation" &&
        m.round === 1 &&
        m.workshopLabel !== "Basket 3c3" &&
        m.categoryLabel === CATEGORIES[0] &&
        m.teams.every((t) => !duelNumbers.includes(t.number)),
    )!;
    const [C, D] = late.teams.map(teamLabel);
    // 11 Story : une équipe de 11-14 ans hors de cette rencontre.
    const storyNumber = [1, 2, 3, 4].find((n) => !late.teams.some((t) => t.number === n))!;

    // Démarrer le tournoi : la saisie s'ouvre.
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();

    const scorerLink = await createStaffLink(
      charge,
      tournamentId,
      "Animation basket",
      "Saisie des scores",
      "Basket 3c3",
    );
    const tableLink = await createStaffLink(charge, tournamentId, "Table", "Table de marque", undefined, scorerLink);

    // Visiteur : classement public ouvert avant toute saisie (rafraîchi toutes les 10 s).
    const visitorCtx = await browser.newContext();
    contexts.push(visitorCtx);
    const pub = await visitorCtx.newPage();
    await pub.goto(`/t/${slug}/classement`);
    await expect(pub.getByRole("heading", { name: "Classement" })).toBeVisible();
    await pub.getByRole("tab", { name: duel.categoryLabel }).click();
    await expect(standingRow(pub, A)).toBeVisible();
    await expectStanding(standingRow(pub, A), { points: "0" });

    // 2. Animateur·rice : son seul atelier, la rencontre en cours ; duel 7–5.
    const scorer = await openStaffLink(browser, scorerLink, SCORER_NAME);
    contexts.push(scorer.ctx);
    await scorer.page.goto("/staff/saisie");
    await expect(scorer.page.getByRole("heading", { name: "Saisie des résultats" })).toBeVisible();
    await expect(scorer.page.getByRole("navigation", { name: "Ateliers" })).toHaveCount(0); // un seul atelier
    const card = (page: Page) =>
      page.getByRole("region", { name: "En cours" }).getByRole("article").filter({ hasText: A });
    const entry = card(scorer.page);
    await expect(entry.getByRole("heading")).toContainText("Tour 2");
    await expect(entry.getByRole("status")).toContainText("À saisir avant");
    await entry.getByLabel(`Score de ${A}`, { exact: true }).fill("7");
    await entry.getByLabel(`Score de ${B}`, { exact: true }).fill("5");
    await expect(entry.getByText(`→ ${A} 4 pts · ${B} 2 pts`)).toBeVisible();
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("status")).toContainText("Enregistré ✓ · modifiable jusqu'à");

    // Classement public mis à jour en 12 s au plus (sondage toutes les 10 s).
    await expectStanding(standingRow(pub, A), { points: "4", diff: "+2" });
    await expectStanding(standingRow(pub, B), { points: "2", diff: "−2" }, 2_000);

    // Correction avant le délai : aucun motif demandé.
    await entry.getByLabel(`Score de ${B}`, { exact: true }).fill("6");
    await expect(entry.getByLabel(/^Motif de la correction/)).toHaveCount(0);
    await entry.getByRole("button", { name: "Valider" }).click();
    await expect(entry.getByRole("status")).toContainText("Enregistré ✓ · modifiable jusqu'à");
    await expectStanding(standingRow(pub, A), { points: "4", diff: "+1" });

    // Le tour 1 est hors délai : l'animateur·rice ne peut plus saisir, la table seule.
    await scorer.page.getByText(/^Tours précédents/).click();
    await expect(
      scorer.page.getByText("Délai de saisie passé : la table de marque saisit ce résultat.").first(),
    ).toBeVisible();

    // 3. Deux onglets saisissent la même rencontre : le second, fondé sur une version dépassée, reçoit le conflit.
    const tab1 = await scorer.ctx.newPage();
    const tab2 = await scorer.ctx.newPage();
    await tab1.goto("/staff/saisie");
    await tab2.goto("/staff/saisie");
    await card(tab1).getByLabel(`Score de ${A}`, { exact: true }).fill("8");
    await card(tab2).getByLabel(`Score de ${A}`, { exact: true }).fill("9");
    await card(tab1).getByRole("button", { name: "Valider" }).click();
    await expect(card(tab1).getByRole("status")).toContainText("Enregistré ✓");
    await card(tab2).getByRole("button", { name: "Valider" }).click();
    const conflict = card(tab2).getByRole("alert");
    await expect(conflict).toContainText("Résultat modifié entre-temps");
    await expect(conflict).toContainText(`saisi par ${SCORER_NAME}`);
    await expect(conflict).toContainText(`${A} : score 8–6, 4 pts`);
    await conflict.getByRole("button", { name: "Reprendre" }).click();
    await expect(card(tab2).getByLabel(`Score de ${A}`, { exact: true })).toHaveValue("8");
    await expect(card(tab2).getByRole("status")).toContainText("Enregistré ✓");
    await tab1.close();
    await tab2.close();

    // 4. Table de marque : un autre atelier, rencontre du tour 1 (hors délai), première saisie sans motif.
    const table = await openStaffLink(browser, tableLink, TABLE_NAME);
    contexts.push(table.ctx);
    const tp = table.page;
    await tp.goto("/staff/table");
    await expect(tp.getByRole("heading", { name: "Table de marque" })).toBeVisible();
    await expect(tp.getByRole("status").filter({ hasText: /^Actualisé à/ })).toBeVisible();
    const lateCell = tp.getByRole("button", {
      name: new RegExp(
        `^Tour 1 · ${escapeRegExp(late.workshopLabel)} · ${escapeRegExp(`${C} contre ${D}`)} : manquant$`,
      ),
    });
    await lateCell.click();
    const dialog = tp.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("status")).toContainText("Saisie tardive");
    await dialog.getByLabel(`Score de ${C}`, { exact: true }).fill("3");
    await dialog.getByLabel(`Score de ${D}`, { exact: true }).fill("1");
    // Double point joué par l'équipe gagnante : 4 × 2 = 8 points.
    await dialog.getByRole("button", { name: "Carte coach…" }).click();
    await dialog.getByLabel(`Carte jouée par ${C}`).selectOption({ label: "Double point" });
    await expect(dialog.getByText(`→ ${C} 8 pts · ${D} 2 pts`)).toBeVisible();
    await expect(dialog.getByLabel(/^Motif de la correction/)).toHaveCount(0); // première saisie : pas de motif
    await dialog.getByRole("button", { name: "Valider" }).click();
    await expect(dialog.getByRole("status")).toContainText("Enregistré ✓ · délai passé : correction avec motif");
    await dialog.getByRole("button", { name: "Fermer" }).click();
    await expect(dialog).toHaveCount(0);

    // Forfait de journée de l'équipe 16 : ses rencontres à venir passent forfait.
    const teams = tp.getByRole("region", { name: "Équipes", exact: true });
    const team16 = teams.getByRole("listitem").filter({ hasText: "n° 16 Équipe 16" });
    await team16.getByRole("button", { name: "Forfait pour la journée…" }).click();
    await team16.getByRole("button", { name: "Confirmer le forfait" }).click();
    await expect(teams.getByRole("status")).toContainText(
      /n° 16 Équipe 16 : forfait pour la journée, \d+ rencontres? à venir/,
    );
    await expect(team16.getByText("Forfait", { exact: true })).toBeVisible();

    // 11 Story : contrat rempli.
    const story = tp.getByRole("region", { name: "11 Story" });
    const story1 = story
      .getByRole("listitem")
      .filter({ hasText: new RegExp(`^n° ${storyNumber} Équipe 0${storyNumber} `) });
    // Case contrôlée : elle reflète l'état enregistré, relu après la sauvegarde.
    await story1.getByRole("checkbox").click();
    await expect(story1.getByRole("checkbox")).toBeChecked();
    await expect(story1).toContainText("rempli");

    // Correction après le délai : motif exigé (refus sans motif), puis enregistrée et tracée.
    await tp
      .getByRole("button", {
        name: new RegExp(`^Tour 1 · ${escapeRegExp(late.workshopLabel)} · ${escapeRegExp(`${C} contre ${D}`)} : `),
      })
      .click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(`Score de ${D}`, { exact: true }).fill("2");
    const reason = dialog.getByLabel("Motif de la correction (obligatoire après le délai)");
    await expect(reason).toBeVisible();
    await dialog.getByRole("button", { name: "Valider" }).click();
    await expect(dialog.getByRole("alert")).toContainText("indiquez le motif");
    await reason.fill(REASON);
    await dialog.getByRole("button", { name: "Valider" }).click();
    await expect(dialog.getByRole("status")).toContainText("Enregistré ✓ · délai passé");
    const history = dialog.getByRole("region", { name: "Historique des corrections" });
    await expect(history).toContainText(`${TABLE_NAME} · motif : ${REASON}`);
    await expect(history).toContainText(`Après : ${C} : score 3–2, 8 pts`);
    await dialog.getByRole("button", { name: "Fermer" }).click();
    await expect(
      tp.getByRole("button", {
        name: new RegExp(
          `^Tour 1 · ${escapeRegExp(late.workshopLabel)} · ${escapeRegExp(`${C} contre ${D}`)} : corrigé$`,
        ),
      }),
    ).toBeVisible({ timeout: 12_000 });

    // 5. Public : résultats visibles, équipe 16 forfait ; ni joueur·se, ni motif, ni auteur.
    await pub.reload();
    await pub.getByRole("tab", { name: late.categoryLabel }).click();
    await expectStanding(standingRow(pub, C), { points: "8", diff: "+1" });
    await pub.getByRole("tab", { name: CATEGORIES[1] }).click();
    await expect(standingRow(pub, "n° 16 Équipe 16")).toContainText("forfait");
    const html: string[] = [await pub.content()];
    for (const path of ["equipe/1", `equipe/${duel.teams[0].number}`, `equipe/${late.teams[0].number}`]) {
      await pub.goto(`/t/${slug}/${path}`);
      await expect(pub.getByRole("heading", { name: "Derniers résultats" })).toBeVisible();
      await expect(pub.getByRole("status").filter({ hasText: /Chargement/ })).toHaveCount(0);
      html.push(await pub.content());
    }
    const { data: results, error: resErr } = await anonClient().rpc("public_results", { p_slug: slug });
    expect(resErr).toBeNull();
    const json = JSON.stringify(results);
    expect(json).toContain('"score":8'); // le JSON public contient bien les résultats saisis
    for (const text of [...html, json]) {
      for (const secret of [PLAYER.last, PLAYER.first, REASON, "Motifsecret", SCORER_NAME, TABLE_NAME, "Référent 1"])
        expect(text).not.toContain(secret);
    }
    // Le JSON public ne contient ni version, ni auteur, ni journal des corrections.
    expect(json).not.toMatch(/"(enteredBy|version|corrections|reason|author)"/);

    // Lecture staff refusée au visiteur sans compte.
    const { error: staffErr } = await anonClient().rpc("staff_results", { p_tournament_id: tournamentId });
    expect(staffErr).not.toBeNull();
  } finally {
    for (const c of contexts.reverse()) await c.close();
  }
});

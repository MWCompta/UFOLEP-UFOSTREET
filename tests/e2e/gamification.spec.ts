import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";
import { E2E_PASSWORD } from "../../scripts/lib/e2e-constants";
import { computeMatchPoints } from "../../src/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES } from "../../src/domain/scoring/rules";
import { DEFAULT_FINALS } from "../../src/domain/tournament/finals";
import { OTHER_COMMITTEE_LABEL } from "../../src/lib/loyalty/badges";
import { deleteE2eTournaments, forceTournamentSlug, localDb, login, serviceClient } from "./helpers";

// Module 8 : gamification, de la publication à la clôture.
// Parcours : le chargé publie un planning (16 équipes, 2 catégories) ; un·e joueur·se de l'équipe 1 a
// 3 participations passées (dont une dans un autre département). Avant tout résultat : carte de défis
// entièrement « à réussir » sur la page de l'équipe, « 0 % des matchs joués » sur la page du tournoi,
// badge sur la page équipe et au classement, sans nom ni « autre département ». Après un nul puis
// 3 victoires de l'équipe 1 : « Série » acquis et « ⬢ 1 » au classement. Le nul d'abord évite
// « Démarrage canon » (2 premières victoires), qui ferait « ⬢ 2 ». Après la clôture : trophée « Série »
// avec sa rareté et carte d'équipe PNG téléchargée.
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
/** Identité d'un·e joueur·se de l'équipe 1 : jamais publique. */
const PLAYER = { last: "Zorglubnom", first: "Quentinprenom", birth: "2014-05-05" };
/** Équipe suivie (première de la première catégorie). */
const TEAM = "n° 1 Équipe 01";

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
const randomSlug = () => `e2e-${Math.random().toString(36).slice(2, 8)}`;

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} est requis`);
  return value;
}

const anonClient = () =>
  createClient(env("NEXT_PUBLIC_SUPABASE_URL"), env("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** Tournoi d'une journée (aujourd'hui) créé par l'interface avec les deux catégories. */
async function createTournament(page: Page, slug: string) {
  await page.goto("/espace/tournois/nouveau");
  await page.getByLabel("Nom du tournoi").fill("E2E Gamification");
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

/** Ateliers (8 en rotation, barème duel), 16 équipes confirmées, un·e joueur·se dans l'équipe 1. */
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
  const t = await db
    .from("teams")
    .insert(
      Array.from({ length: TEAM_COUNT }, (_, i) => ({
        tournament_id: tournamentId,
        category_id: catId(CATEGORIES[i < 8 ? 0 : 1]),
        number: i + 1,
        name: `Équipe ${String(i + 1).padStart(2, "0")}`,
        referent_name: `Référent ${i + 1}`,
        referent_email: `gamification${i + 1}@test.local`,
        status: "confirmed",
        registered_via: "online",
      })),
    )
    .select("id, number");
  if (t.error) throw t.error;
  const teamId = t.data.find((x) => x.number === 1)!.id as string;
  const p = await db.from("players").insert({
    team_id: teamId,
    last_name: PLAYER.last,
    first_name: PLAYER.first,
    birth_date: PLAYER.birth,
    street: "1 rue du Test",
    postal_code: "54300",
    city: "Lunéville",
    parental_consent: true,
    image_consent: true,
  });
  if (p.error) throw p.error;
  const f = await db.from("tournaments").update({ finals: { ...DEFAULT_FINALS, format: "none" } }).eq("id", tournamentId);
  if (f.error) throw f.error;
  return teamId;
}

/**
 * Trois tournois terminés avant celui-ci, copies de celui-ci, où la même personne était dans une équipe
 * présente ; le dernier dans un autre comité (le badge « Autre département » existe donc côté chargé).
 */
async function seedPastParticipations(tournamentId: string) {
  const client = await localDb("gamification.spec");
  try {
    for (const [i, year] of [2021, 2022, 2023].entries()) {
      const { rows } = await client.query<{ id: string }>(
        `insert into public.tournaments
         select (jsonb_populate_record(null::public.tournaments, to_jsonb(t) || jsonb_build_object(
           'id', gen_random_uuid(), 'slug', $2::text, 'name', 'E2E Passé', 'status', 'finished',
           'starts_on', $3::date, 'ends_on', $3::date,
           'committee_id', case when $4::boolean
             then (select c.id from public.committees c where c.id <> t.committee_id limit 1)
             else t.committee_id end))).*
           from public.tournaments t where t.id = $1
         returning id`,
        [tournamentId, randomSlug(), `${year}-05-01`, i === 2],
      );
      await client.query(
        `with category as (
           insert into public.tournament_categories (tournament_id, label, sort_order)
           values ($1, 'Mixte', 0) returning id
         ), team as (
           insert into public.teams (tournament_id, category_id, number, name, referent_name,
             referent_email, status, registered_via)
           select $1, id, 1, 'Passée', 'Référent', 'passe@test.local', 'present', 'online' from category
           returning id
         )
         insert into public.players (team_id, last_name, first_name, birth_date, street, postal_code,
           city, parental_consent, image_consent)
         select id, $2, $3, $4, '1 rue du Test', '54300', 'Lunéville', true, true from team`,
        [rows[0].id, PLAYER.last, PLAYER.first, PLAYER.birth],
      );
    }
  } finally {
    await client.end();
  }
}

/** Les 4 premières rencontres de l'équipe : un nul 2–2, puis 3 victoires 3–1, saisies par le chargé. */
async function enterTeamResults(tournamentId: string, teamId: string) {
  const db = await localDb("gamification.spec");
  let matches: { id: string; teams: string[] }[];
  try {
    ({ rows: matches } = await db.query(
      `select m.id, json_agg(mt.team_id order by mt.position) as teams
         from public.matches m
         join public.match_teams mt on mt.match_id = m.id
        where m.tournament_id = $1 and m.phase = 'rotation'
        group by m.id
       having bool_or(mt.team_id = $2)
        order by m.round
        limit 4`,
      [tournamentId, teamId],
    ));
  } finally {
    await db.end();
  }
  expect(matches, "rencontres de l'équipe 1").toHaveLength(4);
  const supabase = anonClient();
  const { error: authErr } = await supabase.auth.signInWithPassword({ email: "charge54@test.local", password: E2E_PASSWORD });
  if (authErr) throw authErr;
  for (const [i, match] of matches.entries()) {
    const entries = match.teams.map((id) => ({ teamId: id, score: i === 0 ? 2 : id === teamId ? 3 : 1 }));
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

/** Pages publiques sans nom ni prénom de joueur·se, ni mention d'un autre département. */
async function expectPrivate(page: Page) {
  const html = await page.content();
  expect(html).not.toContain(PLAYER.last);
  expect(html).not.toContain(PLAYER.first);
  expect(html).not.toMatch(/autre département|otherCommittee/i);
}

test.beforeAll(async () => {
  await deleteE2eTournaments();
});

// Les tournois passés ne doivent pas rester dans la base locale (saison, accueil).
test.afterAll(async () => {
  await deleteE2eTournaments();
});

test("défis, badges et trophées : avant, pendant et après le tournoi", async ({ browser }) => {
  test.setTimeout(300_000);
  const slug = randomSlug();
  const chargeCtx = await browser.newContext();
  const visitorCtx = await browser.newContext({ acceptDownloads: true });
  try {
    // 1. Planning publié, tournoi pas commencé, aucun résultat.
    const charge = await chargeCtx.newPage();
    charge.on("dialog", (d) => d.accept());
    await login(charge, "charge54@test.local");
    const tournamentId = await createTournament(charge, slug);
    const teamId = await seed(tournamentId);
    await seedPastParticipations(tournamentId);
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

    // Témoin : le chargé voit bien « Autre département » pour ce·tte joueur·se.
    await charge.goto(`${base}/equipes/${teamId}`);
    await expect(charge.getByLabel(OTHER_COMMITTEE_LABEL).first()).toBeVisible();

    const visitor = await visitorCtx.newPage();
    const badge = visitor.getByRole("group", { name: "1 badge de fidélité" });
    const challenges = visitor.getByRole("heading", { name: "Défis", exact: true }).locator("..");
    const row = visitor.getByRole("row").filter({ hasText: TEAM });

    // Page équipe : carte de défis en silhouette, badge.
    await visitor.goto(`/t/${slug}/equipe/1`);
    const shields = challenges.getByRole("listitem").getByRole("img");
    await expect(shields.first()).toBeVisible({ timeout: 15_000 });
    const states = await shields.evaluateAll((els) => els.map((e) => e.getAttribute("data-state")));
    expect(states.length).toBeGreaterThanOrEqual(10);
    expect(new Set(states)).toEqual(new Set(["pending"]));
    await expect(challenges.getByRole("img", { name: "Série, à réussir" })).toBeVisible();
    await expect(badge).toBeVisible();
    await expectPrivate(visitor);

    // Page du tournoi : rien de joué.
    await visitor.goto(`/t/${slug}`);
    await expect(visitor.getByRole("heading", { name: "Défis du tournoi" })).toBeVisible({ timeout: 15_000 });
    await expect(visitor.getByText("0 % des matchs joués")).toBeVisible();
    await expectPrivate(visitor);

    // Classement : badge sous le nom de l'équipe, aucun défi réussi.
    await visitor.goto(`/t/${slug}/classement`);
    await expect(row.getByRole("group", { name: "1 badge de fidélité" })).toBeVisible({ timeout: 15_000 });
    await expect(row.getByRole("img", { name: /défis? réussis?/ })).toHaveCount(0);
    await expectPrivate(visitor);

    // La lecture publique ne porte que des paliers.
    const { data: before, error: beforeErr } = await anonClient().rpc("public_gamification", { p_slug: slug });
    expect(beforeErr).toBeNull();
    const badges = (before as { badges: { teamId: string; previous: number[] }[] }).badges;
    expect(badges.find((b) => b.teamId === teamId)).toEqual({ teamId, previous: [3] });
    expect(JSON.stringify(before)).not.toMatch(/Zorglubnom|Quentinprenom|otherCommittee/);

    // 2. Tournoi démarré : un nul puis 3 victoires de l'équipe 1.
    await charge.goto(`${base}/planning`);
    await charge.getByRole("button", { name: "Démarrer le tournoi" }).click();
    await expect(charge.getByRole("status").filter({ hasText: "Tournoi démarré" })).toBeVisible();
    await enterTeamResults(tournamentId, teamId);

    await visitor.goto(`/t/${slug}/equipe/1`);
    await expect(challenges.getByRole("img", { name: "Série, acquis" })).toBeVisible({ timeout: 15_000 });
    await expect(badge).toBeVisible();
    await expectPrivate(visitor);
    await visitor.goto(`/t/${slug}/classement`);
    await expect(row.getByRole("img", { name: "1 défi réussi" })).toHaveText("⬢ 1", { timeout: 15_000 });
    await expectPrivate(visitor);

    // 3. Clôture par le chargé : trophées et rareté.
    await charge.goto(`${base}/infos`);
    await charge.getByRole("button", { name: "Terminer le tournoi / voir les résultats" }).click();
    await charge
      .getByRole("group", { name: "Terminer le tournoi ?" })
      .getByRole("button", { name: "Terminer le tournoi", exact: true })
      .click();
    await charge.waitForURL(`**${base}/resultats`);

    await visitor.goto(`/t/${slug}/equipe/1`);
    const trophies = visitor.getByRole("heading", { name: "Trophées" }).locator("..");
    const serie = trophies.getByRole("listitem").filter({ hasText: "Série" });
    await expect(serie).toBeVisible({ timeout: 15_000 });
    // Une équipe sur 16 : 6 %.
    await expect(serie).toContainText("6 % des équipes du tournoi");
    await expect(visitor.getByRole("heading", { name: "Défis", exact: true })).toHaveCount(0);
    await expect(badge).toBeVisible();
    await expectPrivate(visitor);

    // 4. Carte d'équipe : PNG non vide.
    const [download] = await Promise.all([
      visitor.waitForEvent("download"),
      visitor.getByRole("button", { name: "Télécharger la carte de l'équipe" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("carte-equipe-1.png");
    const file = await readFile((await download.path())!);
    expect(file.byteLength).toBeGreaterThan(1000);
    expect(file.subarray(1, 4).toString()).toBe("PNG");

    // Page du tournoi, classement et écran géant : toujours sans nom ni « autre département ».
    for (const path of ["", "/classement", "/ecran"]) {
      await visitor.goto(`/t/${slug}${path}`);
      await expect(visitor.getByRole("row").filter({ hasText: TEAM }).first()).toBeVisible({ timeout: 30_000 });
      await expectPrivate(visitor);
    }
  } finally {
    await visitorCtx.close();
    await chargeCtx.close();
  }
});

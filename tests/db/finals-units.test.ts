import { beforeAll, describe, expect, it } from "vitest";
import { buildBracket } from "@/domain/finals/bracket";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectRaise } from "./harness";

// Phase finale par unité de qualification (migration 20261225001500_finals_units) : groupe
// fusionné jusqu'à la fin = une unité ; « première phase seulement » = une unité par
// catégorie, qualifiable une fois toutes les rencontres du groupe saisies ; tableaux
// existants (unité = catégorie) inchangés.

type Fixtures = {
  manager54: string;
  c54: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
};

type Seeded = {
  id: string;
  slug: string;
  mixte: string;
  feminine: string;
  /** Groupe Mixte + Féminine (null : catégories seules). */
  group: string | null;
  /** 8 équipes Mixte, 4 Féminine. */
  m: string[];
  w: string[];
  /** Rencontres du tour 1 et du tour 2, dans l'ordre du brouillon (tour 1 : Mixte, puis Féminine). */
  round1: string[];
  round2: string[];
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[] = []): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

/**
 * Tournoi en cours, planning publié, phase finale « demi-finales » (4 qualifiés). Groupe
 * Mixte + Féminine (option `merged`) ou catégories seules (`merged` null). Tour 1 : Mixte
 * contre Mixte et Féminine contre Féminine ; tour 2 : Mixte contre Féminine (catégories
 * seules : chacune entre elles).
 */
async function seed(merged: boolean | null): Promise<Seeded> {
  const day = "2030-06-20";
  const settings = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 3, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
    defaultDurationMinutes: 10, ruptures: 0, storyChallenge: true, coachCards: true, forfeitPoints: 0,
    tieBreakers: ["points", "draw"],
  };
  const finals = {
    format: "semis", qualifiers: null, seeding: "ranking", thirdPlace: false, placementMatches: false,
    tieBreak: "sudden_death",
  };
  const slug = `u-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi unités', 'rdv', $5, $5, $6, $7, 'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, day, JSON.stringify(settings), JSON.stringify(finals)],
  );
  const cat = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, order],
      )
    ).id;
  const mixte = await cat("Mixte", 0);
  const feminine = await cat("Féminine", 1);
  const ws = async (label: string) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation)
         values ($1, $2, $3, 'Terrain 1', '{"type":"versus"}', 10, true) returning id`,
        [t.id, f.classicActivity, label],
      )
    ).id;
  const w1 = await ws("Foot");
  const w2 = await ws("Basket");
  const w3 = await ws("Hand");
  const w4 = await ws("Volley");
  let number = 0;
  const team = async (categoryId: string) =>
    (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
        [t.id, categoryId, ++number, `Équipe ${number} ${crypto.randomUUID().slice(0, 6)}`],
      )
    ).id;
  const m: string[] = [];
  for (let i = 0; i < 8; i++) m.push(await team(mixte));
  const w: string[] = [];
  for (let i = 0; i < 4; i++) w.push(await team(feminine));

  let group: string | null = null;
  if (merged !== null) {
    await callAs(f.manager54, "select public.set_play_groups($1, $2::jsonb, false)", [
      t.id,
      JSON.stringify([{ categoryIds: [mixte, feminine], finalsMerged: merged }]),
    ]);
    group = (await one<{ g: string }>("select play_group_id g from tournament_categories where id = $1", [mixte])).g;
  }
  const gM = group ?? mixte;
  const gW = group ?? feminine;
  const pair = (x: string, y: string) => [
    { teamId: x, position: 1 },
    { teamId: y, position: 2 },
  ];
  const draft: ScheduleDraft = {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [{ dayIndex: 1, date: day, startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null }],
    breaks: [],
    matches: [
      { phase: "rotation", round: 1, workshopId: w1, groupId: gM, teams: pair(m[0], m[1]) },
      { phase: "rotation", round: 1, workshopId: w2, groupId: gW, teams: pair(w[0], w[1]) },
      ...(group
        ? [
            { phase: "rotation" as const, round: 2, workshopId: w3, groupId: group, teams: pair(m[2], w[2]) },
            { phase: "rotation" as const, round: 2, workshopId: w4, groupId: group, teams: pair(m[3], w[3]) },
          ]
        : [
            { phase: "rotation" as const, round: 2, workshopId: w3, groupId: mixte, teams: pair(m[2], m[3]) },
            { phase: "rotation" as const, round: 2, workshopId: w4, groupId: feminine, teams: pair(w[2], w[3]) },
          ]),
    ],
  };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(draft)]);
  const wref = (id: string, label: string) => ({
    id, label, locationLabel: "Terrain 1", ruleType: "versus", durationMinutes: 10, inRotation: true,
    isRupture: false, ruptureFormat: "together" as const,
  });
  const allTeams = [...m.map((id) => [id, mixte]), ...w.map((id) => [id, feminine])];
  const groups = group ? [{ id: group, categoryIds: [mixte, feminine], finalsMerged: merged === true }] : [];
  const snapshot = buildSnapshot(draft, {
    tournament: { id: t.id, name: "Tournoi unités", slug, startsOn: day, endsOn: day },
    teams: allTeams.map(([id, categoryId], i) => ({
      id, number: i + 1, name: `Équipe ${i + 1}`, categoryId, groupId: group ?? categoryId, status: "confirmed",
    })),
    workshops: [wref(w1, "Foot"), wref(w2, "Basket"), wref(w3, "Hand"), wref(w4, "Volley")],
    categories: [
      { id: mixte, label: "Mixte", sortOrder: 0 },
      { id: feminine, label: "Féminine", sortOrder: 1 },
    ],
    groups,
    generatedAt: new Date().toISOString(),
  });
  // Toutes les équipes classées figurent au planning publié (final_qualify ne retient qu'elles).
  snapshot.teams = allTeams.map(([id, categoryId], i) => ({ teamId: id, number: i + 1, name: `Équipe ${i + 1}`, categoryId }));
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [t.id, JSON.stringify(snapshot)]);
  await db.query("update tournaments set status = 'in_progress' where id = $1", [t.id]);
  const rows = await db.query<{ id: string; round: number }>(
    "select id, round from matches where tournament_id = $1 order by round, array_position($2::uuid[], workshop_id)",
    [t.id, [w1, w2, w3, w4]],
  );
  return {
    id: t.id,
    slug,
    mixte,
    feminine,
    group,
    m,
    w,
    round1: rows.filter((r) => r.round === 1).map((r) => r.id),
    round2: rows.filter((r) => r.round === 2).map((r) => r.id),
  };
}

const semis = JSON.stringify(buildBracket("semis", 4, { thirdPlace: false, placementMatches: false }));
const QUALIFY = "select public.final_qualify($1, $2, $3, $4)";
const qualify = (s: Seeded, unitId: string, ranked: string[]) =>
  callAs(f.manager54, QUALIFY, [s.id, unitId, ranked, semis]);
/** Résultat saisi (sans détail) : la rencontre compte comme réglée. */
const settle = (matchIds: string[]) =>
  db.query("insert into match_results (match_id) select unnest($1::uuid[])", [matchIds]);
const brackets = (s: Seeded) =>
  db.query<{ category_id: string; seeds: string[]; prelim_ranks: number[] }>(
    "select category_id, seeds, prelim_ranks from final_brackets where tournament_id = $1 order by qualified_at",
    [s.id],
  );

type PubCategory = {
  categoryId: string;
  unitId: string;
  label: string;
  seeds: { seed: number; teamId: string; prelimRank: number; categoryId: string }[];
  matches: { teamA: string | null; teamB: string | null }[];
};
type Pub = {
  seeding: string;
  groups: { id: string; categoryIds: string[]; finalsMerged: boolean }[];
  categories: PubCategory[];
};
const publicFinals = async (s: Seeded) =>
  (await callAs<{ p: Pub }>(null, "select public.public_finals($1) p", [s.slug]))[0].p;

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>(
      "select id from activities where program_id = $1 and family_id = 'classic' limit 1",
      [programId],
    )
  ).id;
  const manager54 = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  f = { manager54, c54, programId, seasonId, classicActivity };
});

describe("unités de qualification", () => {
  it("_unit_of_category et _unit_categories : groupe fusionné jusqu'à la fin, sinon catégorie", async () => {
    const merged = await seed(true);
    const first = await seed(false);
    const unit = async (c: string) => (await one<{ u: string }>("select public._unit_of_category($1) u", [c])).u;
    const cats = async (s: Seeded, u: string) =>
      (await one<{ c: string[] }>("select public._unit_categories($1, $2) c", [s.id, u])).c;
    expect(await unit(merged.mixte)).toBe(merged.group);
    expect(await unit(merged.feminine)).toBe(merged.group);
    expect(await cats(merged, merged.group!)).toEqual([merged.mixte, merged.feminine]);
    expect(await cats(merged, merged.mixte)).toEqual([]);
    expect(await unit(first.feminine)).toBe(first.feminine);
    expect(await cats(first, first.feminine)).toEqual([first.feminine]);
    expect(await cats(first, first.group!)).toEqual([]);
    // Unité d'un autre tournoi : aucune catégorie.
    expect(await cats(first, merged.group!)).toEqual([]);
    expect((await one<{ u: string | null }>("select public._unit_of_category($1) u", [crypto.randomUUID()])).u).toBeNull();
  });

  it("final_brackets : unité du tournoi exigée (CATEGORY_NOT_FOUND)", async () => {
    const s = await seed(true);
    const insert = (unitId: string) =>
      db.query(
        "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
        [s.id, unitId, [s.m[0], s.w[0]]],
      );
    await expectRaise(insert(s.mixte), "CATEGORY_NOT_FOUND");
    await expectRaise(insert(crypto.randomUUID()), "CATEGORY_NOT_FOUND");
    await insert(s.group!);
    expect(await brackets(s)).toHaveLength(1);
  });
});

describe("groupe fusionné jusqu'à la fin", () => {
  it("qualification du groupe : 4 qualifiés pris dans les 12, toutes catégories ; une catégorie seule refusée", async () => {
    const s = await seed(true);
    await expectRaise(qualify(s, s.mixte, [s.m[0], s.m[1], s.m[2], s.m[3]]), "CATEGORY_NOT_FOUND");
    // Pas de condition « groupe réglé » : l'unité est le groupe entier.
    const ranked = [s.w[0], s.m[0], s.m[1], s.w[1]];
    await qualify(s, s.group!, ranked);
    expect(await brackets(s)).toEqual([{ category_id: s.group, seeds: ranked, prelim_ranks: [1, 2, 3, 4] }]);
    await expectRaise(qualify(s, s.group!, ranked), "CATEGORY_QUALIFIED");
    // Équipe hors du tournoi : refusée comme avant.
    const other = await seed(true);
    await expectRaise(qualify(other, other.group!, [other.w[0], other.m[0], other.m[1], s.w[1]]), "FINALS_INVALID_TEAMS");

    const pub = await publicFinals(s);
    expect(pub.groups).toEqual([{ id: s.group, categoryIds: [s.mixte, s.feminine], finalsMerged: true }]);
    expect(pub.categories).toHaveLength(1);
    const [c] = pub.categories;
    expect(c.categoryId).toBe(s.group);
    expect(c.unitId).toBe(s.group);
    expect(c.label).toBe("Mixte + Féminine");
    expect(c.seeds.map((x) => x.categoryId)).toEqual([s.feminine, s.mixte, s.mixte, s.feminine]);
    expect(c.matches.length).toBeGreaterThan(0);
  });

  it("verrous par groupe : résultat d'une rencontre (category_id null), tirage, bonus, nouvelle équipe", async () => {
    const s = await seed(true);
    await qualify(s, s.group!, [s.w[0], s.m[0], s.m[1], s.w[1]]);
    await expectRaise(settle([s.round2[0]]), "CATEGORY_QUALIFIED");
    await expectRaise(
      db.query("insert into tie_draws (tournament_id, play_group_id, team_ids) values ($1, $2, $3)", [
        s.id,
        s.group,
        [s.m[4], s.m[5]],
      ]),
      "CATEGORY_QUALIFIED",
    );
    await expectRaise(db.query("update teams set bonus_points = 3 where id = $1", [s.m[7]]), "CATEGORY_QUALIFIED");
    await expectRaise(
      db.query(
        `insert into teams (tournament_id, category_id, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, 'Sur place', 'Sam Durand', 'sam@example.org', 'present', 'onsite')`,
        [s.id, s.feminine],
      ),
      "CATEGORY_QUALIFIED",
    );
    // Annulation : tout redevient possible.
    await callAs(f.manager54, "select public.final_cancel($1, $2)", [s.id, s.group]);
    await settle([s.round2[0]]);
  });

  it("suppression du tournoi qualifié : permise (cascades)", async () => {
    const s = await seed(true);
    await settle(s.round1);
    await db.query("insert into tie_draws (tournament_id, play_group_id, team_ids) values ($1, $2, $3)", [
      s.id,
      s.group,
      [s.m[4], s.m[5]],
    ]);
    await qualify(s, s.group!, [s.w[0], s.m[0], s.m[1], s.w[1]]);
    // Garde « brouillon seulement » levée le temps de la suppression (une transaction).
    await db.query(
      `begin;
       alter table tournaments disable trigger tournaments_delete_guard;
       delete from tournaments where id = '${s.id}';
       alter table tournaments enable trigger tournaments_delete_guard;
       commit;`,
    );
    expect(await brackets(s)).toEqual([]);
  });
});

describe("première phase seulement", () => {
  it("Féminine : refusée tant qu'une rencontre du groupe n'est pas réglée, puis rang préliminaire = rang dans Féminine", async () => {
    const s = await seed(false);
    const ranked = [s.w[2], s.w[0], s.w[3], s.w[1]];
    // Une rencontre Mixte contre Mixte sans résultat bloque aussi Féminine.
    await settle([s.round1[1], ...s.round2]);
    await expectRaise(qualify(s, s.feminine, ranked), "FINALS_GROUP_OPEN");
    // Atelier fermé : sa rencontre ne compte pas.
    await db.query(
      "update workshops set closed_at = now() where id = (select workshop_id from matches where id = $1)",
      [s.round1[0]],
    );
    await qualify(s, s.feminine, ranked);
    expect(await brackets(s)).toEqual([{ category_id: s.feminine, seeds: ranked, prelim_ranks: [1, 2, 3, 4] }]);
    // Le groupe n'est pas une unité ; une équipe Mixte n'est pas éligible pour Féminine.
    await expectRaise(qualify(s, s.group!, [s.m[0], s.m[1], s.m[2], s.m[3]]), "CATEGORY_NOT_FOUND");

    // Mixte reste qualifiable (son unité) ; une Féminine parmi ses qualifiés est refusée.
    await expectRaise(qualify(s, s.mixte, [s.m[0], s.m[1], s.m[2], s.w[0]]), "FINALS_INVALID_TEAMS");
    await qualify(s, s.mixte, [s.m[0], s.m[1], s.m[2], s.m[3]]);
    const pub = await publicFinals(s);
    expect(pub.groups).toEqual([{ id: s.group, categoryIds: [s.mixte, s.feminine], finalsMerged: false }]);
    expect(pub.categories.map((c) => [c.unitId, c.label])).toEqual([
      [s.mixte, "Mixte"],
      [s.feminine, "Féminine"],
    ]);
  });

  it("Féminine qualifiée : rencontres verrouillées, tirage Mixte permis ; bonus Mixte permis, bonus Féminine refusé", async () => {
    const s = await seed(false);
    await settle([...s.round1, ...s.round2]);
    // Tirage enregistré avant la qualification : Féminine w1 avant w0.
    await db.query("insert into tie_draws (tournament_id, play_group_id, team_ids) values ($1, $2, $3)", [
      s.id,
      s.group,
      [s.w[1], s.w[0]],
    ]);
    await qualify(s, s.feminine, [s.w[0], s.w[1], s.w[2], s.w[3]]);
    await expectRaise(db.query("delete from match_results where match_id = $1", [s.round1[0]]), "CATEGORY_QUALIFIED");
    // Tirage des seules équipes Mixte ajouté : ordre des Féminine inchangé, permis.
    const setDraw = (ids: string[]) =>
      db.query("update tie_draws set team_ids = $3 where tournament_id = $1 and play_group_id = $2", [
        s.id,
        s.group,
        ids,
      ]);
    await setDraw([s.w[1], s.w[0], s.m[5], s.m[4]]);
    await setDraw([s.m[4], s.w[1], s.m[5], s.w[0]]);
    // Deux Féminine réordonnées, ou une Féminine retirée : refusé.
    await expectRaise(setDraw([s.m[4], s.w[0], s.m[5], s.w[1]]), "CATEGORY_QUALIFIED");
    await expectRaise(setDraw([s.m[4], s.w[1], s.m[5]]), "CATEGORY_QUALIFIED");
    await expectRaise(
      db.query("delete from tie_draws where tournament_id = $1 and play_group_id = $2", [s.id, s.group]),
      "CATEGORY_QUALIFIED",
    );
    await db.query("update teams set bonus_points = 2 where id = $1", [s.m[7]]);
    await expectRaise(db.query("update teams set bonus_points = 2 where id = $1", [s.w[3]]), "CATEGORY_QUALIFIED");
    // Option de fusion figée : une unité du groupe est qualifiée.
    await expectRaise(
      callAs(f.manager54, "select public.set_play_groups($1, $2::jsonb, false)", [
        s.id,
        JSON.stringify([{ categoryIds: [s.mixte, s.feminine], finalsMerged: true }]),
      ]),
      "PLAY_GROUPS_QUALIFIED",
    );
    // Passer une équipe Mixte en Féminine : catégorie rejointe qualifiée.
    await expectRaise(
      db.query("update teams set category_id = $2 where id = $1", [s.m[7], s.feminine]),
      "CATEGORY_QUALIFIED",
    );
  });

  it("unité qualifiée : save_schedule_rest refuse de toucher au groupe (CATEGORY_QUALIFIED)", async () => {
    const s = await seed(false);
    await settle([...s.round1, ...s.round2]);
    await qualify(s, s.feminine, [s.w[0], s.w[1], s.w[2], s.w[3]]);
    const rev = (await one<{ r: number }>("select revision r from schedules where tournament_id = $1", [s.id])).r;
    // Tour 2 recalculé : les rencontres du groupe seraient supprimées.
    await expectRaise(
      callAs(f.manager54, "select public.save_schedule_rest($1, $2, 2, $3, $4)", [
        s.id,
        rev,
        JSON.stringify({ matches: [] }),
        JSON.stringify({}),
      ]),
      "CATEGORY_QUALIFIED",
    );
    expect(await one<{ n: number }>("select count(*)::int n from matches where tournament_id = $1", [s.id])).toEqual({
      n: 4,
    });
  });
});

describe("tournoi existant (catégories seules)", () => {
  it("tableau d'une catégorie : public_finals garde son contenu, unitId = categoryId, label = catégorie", async () => {
    const s = await seed(null);
    // Pas de condition « groupe réglé » pour une catégorie seule (comme avant).
    await qualify(s, s.mixte, [s.m[0], s.m[1], s.m[2], s.m[3]]);
    // Tableau écrit comme avant la migration (identifiant de catégorie).
    expect(await brackets(s)).toEqual([
      { category_id: s.mixte, seeds: [s.m[0], s.m[1], s.m[2], s.m[3]], prelim_ranks: [1, 2, 3, 4] },
    ]);
    const pub = await publicFinals(s);
    expect(Object.keys(pub).sort()).toEqual(["categories", "groups", "seeding", "versus"]);
    expect(pub.groups).toEqual([]);
    const [c] = pub.categories;
    expect(Object.keys(c).sort()).toEqual(["categoryId", "label", "matches", "seeds", "unitId"]);
    expect(c).toMatchObject({ categoryId: s.mixte, unitId: s.mixte, label: "Mixte" });
    expect(c.seeds).toEqual(
      [s.m[0], s.m[1], s.m[2], s.m[3]].map((teamId, i) => ({ seed: i + 1, teamId, prelimRank: i + 1, categoryId: s.mixte })),
    );
    // Verrou par catégorie inchangé : Féminine (autre groupe) reste libre.
    await expectRaise(settle([s.round1[0]]), "CATEGORY_QUALIFIED");
    await settle([s.round1[1]]);
    await db.query("update teams set bonus_points = 1 where id = $1", [s.w[0]]);
  });

  it("suppression d'une catégorie d'un groupe qui a une unité qualifiée : PLAY_GROUPS_QUALIFIED", async () => {
    // Catégorie seule qualifiée (sans équipe : tableau écrit directement).
    const solo = await seed(null);
    const empty = (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'Vide', 5) returning id",
        [solo.id],
      )
    ).id;
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [solo.id, empty, [solo.m[0], solo.m[1]]],
    );
    await expectRaise(db.query("delete from tournament_categories where id = $1", [empty]), "PLAY_GROUPS_QUALIFIED");
    await db.query("delete from final_brackets where tournament_id = $1", [solo.id]);
    await db.query("delete from tournament_categories where id = $1", [empty]);

    // Groupe fusionné jusqu'à la fin, qualifié : aucune de ses catégories ne se supprime.
    const merged = await seed(true);
    const extra = (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, 'U18', 2) returning id",
        [merged.id],
      )
    ).id;
    await callAs(f.manager54, "select public.set_play_groups($1, $2::jsonb, true)", [
      merged.id,
      JSON.stringify([{ categoryIds: [merged.mixte, merged.feminine], finalsMerged: true }, { categoryIds: [extra] }]),
    ]);
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [merged.id, merged.group, [merged.m[0], merged.w[0]]],
    );
    await expectRaise(
      db.query("delete from tournament_categories where id = $1", [merged.feminine]),
      "PLAY_GROUPS_QUALIFIED",
    );
    expect(await brackets(merged)).toHaveLength(1);
    // Catégorie d'un autre groupe : permise.
    await db.query("delete from tournament_categories where id = $1", [extra]);
  });
});

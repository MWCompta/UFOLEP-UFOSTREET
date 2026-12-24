import { beforeAll, describe, expect, it } from "vitest";
import { asUser, beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Groupes de rencontre (migration 20261225001400_play_groups) : composition par
// set_play_groups, planning et tirage d'égalité par groupe, tournois existants inchangés.

type Fixtures = {
  manager54: string;
  manager57: string;
  c54: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
  ruptureActivity: string;
};

type Seeded = {
  id: string;
  mixte: string;
  feminine: string;
  u18: string;
  versus: string;
  coop: string;
  rupture: string;
  /** 4 équipes Mixte (1 à 4), 2 Féminine (5, 6), 2 U18 (7, 8). */
  m: string[];
  w: string[];
  u: string[];
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(userId: string | null, sql: string, params: unknown[]): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

async function seedTournament(status = "registration_closed"): Promise<Seeded> {
  const settings = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 3, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
    defaultDurationMinutes: 10, ruptures: 2, storyChallenge: true, coachCards: true, forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi groupes', 'rdv', '2027-04-10', '2027-04-11', $5, '{"mode":"final"}', $6)
     returning id`,
    [f.c54, f.programId, f.seasonId, `g-${crypto.randomUUID().slice(0, 12)}`, JSON.stringify(settings), status === "archived" ? "finished" : status],
  );
  const cat = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, order],
      )
    ).id;
  const mixte = await cat("Mixte", 1);
  const feminine = await cat("Féminine", 2);
  const u18 = await cat("U18", 3);
  const ws = async (activity: string, label: string, rule: string, inRotation: boolean) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation)
         values ($1, $2, $3, 'Terrain 1', $4, 10, $5) returning id`,
        [t.id, activity, label, rule, inRotation],
      )
    ).id;
  const versus = await ws(f.classicActivity, "Foot à 5", '{"type":"versus"}', true);
  const coop = await ws(f.classicActivity, "Relais", '{"type":"cooperation"}', true);
  const rupture = await ws(f.ruptureActivity, "Agilité", '{"type":"winners","winner":3,"other":0}', false);
  let n = 0;
  const team = async (categoryId: string) => {
    n += 1;
    return (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
        [t.id, categoryId, n, `Équipe ${n} ${crypto.randomUUID().slice(0, 6)}`],
      )
    ).id;
  };
  const m = [await team(mixte), await team(mixte), await team(mixte), await team(mixte)];
  const w = [await team(feminine), await team(feminine)];
  const u = [await team(u18), await team(u18)];
  // Archivé (module 6c) : plus rien ne s'y ajoute, on archive après la mise en place.
  if (status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, mixte, feminine, u18, versus, coop, rupture, m, w, u };
}

type Day = { dayIndex: number; date: string; startTime: string; targetEndTime: string | null; roundCount: number; categoryIds: string[] | null };

const T = (teamId: string, position: number) => ({ teamId, position });
const rot = (round: number, workshopId: string, groupId: string, teams: string[]) => ({
  phase: "rotation",
  round,
  workshopId,
  groupId,
  teams: teams.map((id, i) => T(id, i + 1)),
});

function draft(matches: Record<string, unknown>[], days?: Day[], breaks: Record<string, unknown>[] = []) {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 42 },
    roundMinutes: 12,
    days: days ?? [
      { dayIndex: 1, date: "2027-04-10", startTime: "13:30", targetEndTime: "17:00", roundCount: 3, categoryIds: null },
    ],
    breaks,
    matches,
  };
}

const SAVE = "select public.save_schedule($1, $2, $3) r";
const SET = "select public.set_play_groups($1, $2::jsonb, $3)";

const revision = async (s: Seeded) =>
  (await one<{ r: number } | undefined>("select revision r from schedules where tournament_id = $1", [s.id]))?.r ?? 0;

async function save(s: Seeded, d: unknown, userId = f.manager54): Promise<number> {
  return (await callAs<{ r: number }>(userId, SAVE, [s.id, await revision(s), JSON.stringify(d)]))[0].r;
}

type Group = { categoryIds: string[]; finalsMerged?: boolean };

async function setGroups(s: Seeded, groups: Group[], clear = false, userId = f.manager54) {
  await callAs(userId, SET, [s.id, JSON.stringify(groups), clear]);
}

const singles = (s: Seeded): Group[] => [{ categoryIds: [s.mixte] }, { categoryIds: [s.feminine] }, { categoryIds: [s.u18] }];
const merged = (s: Seeded, finalsMerged = false): Group[] => [
  { categoryIds: [s.mixte, s.feminine], finalsMerged },
  { categoryIds: [s.u18] },
];

const groupsOf = async (s: Seeded) =>
  db.query<{ id: string; label: string; play_group_id: string }>(
    "select id, label, play_group_id from tournament_categories where tournament_id = $1 order by sort_order",
    [s.id],
  );
const playGroups = async (s: Seeded) =>
  db.query<{ id: string; finals_merged: boolean }>(
    "select id, finals_merged from play_groups where tournament_id = $1 order by id",
    [s.id],
  );
const groupOf = async (categoryId: string) =>
  (await one<{ g: string }>("select play_group_id g from tournament_categories where id = $1", [categoryId])).g;

/** Planning d'un groupe fusionné Mixte + Féminine (accepté). */
const mergedDraft = (s: Seeded, g: string) =>
  draft([
    rot(1, s.versus, g, [s.m[0], s.w[0]]),
    rot(1, s.coop, g, [s.m[1], s.w[1]]),
    rot(2, s.versus, g, [s.m[2], s.m[3]]),
  ]);

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [programId])
  ).id;
  const ruptureActivity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and name = 'Agilité'", [programId])
  ).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = { manager54, manager57, c54, programId, seasonId, classicActivity, ruptureActivity };
});

describe("tournois existants", () => {
  it("chaque catégorie a son groupe seul (id = catégorie), chaque rencontre le groupe de sa catégorie", async () => {
    const s = await seedTournament();
    expect((await groupsOf(s)).every((c) => c.play_group_id === c.id)).toBe(true);
    expect(await playGroups(s)).toEqual(
      [s.mixte, s.feminine, s.u18].sort().map((id) => ({ id, finals_merged: false })),
    );
    // Charge utile du code en ligne avant la fusion : categoryId seulement.
    await save(s, {
      ...draft([]),
      matches: [{ phase: "rotation", round: 1, workshopId: s.versus, categoryId: s.mixte, teams: [T(s.m[0], 1), T(s.m[1], 2)] }],
    });
    expect(
      await db.query("select category_id, play_group_id from matches where tournament_id = $1", [s.id]),
    ).toEqual([{ category_id: s.mixte, play_group_id: s.mixte }]);

    // Toute la base : invariant des groupes seuls et des rencontres.
    expect(
      await db.query(`
        select c.id from tournament_categories c
        where c.play_group_id <> c.id
          and (select count(*) from tournament_categories o where o.play_group_id = c.play_group_id) = 1`),
    ).toEqual([]);
    expect(
      await db.query("select id from matches where category_id is not null and play_group_id <> category_id"),
    ).toEqual([]);
    expect(await db.query("select 1 from tie_draws where category_id is not null and play_group_id <> category_id")).toEqual([]);
  });
});

describe("set_play_groups : composition", () => {
  it("fusionne Mixte + Féminine sans planning : un groupe neuf, les deux catégories y pointent", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    expect(await groupOf(s.feminine)).toBe(g);
    expect([s.mixte, s.feminine, s.u18]).not.toContain(g);
    expect(await groupOf(s.u18)).toBe(s.u18);
    expect(await playGroups(s)).toEqual([{ id: g, finals_merged: false }, { id: s.u18, finals_merged: false }].sort((a, b) => a.id.localeCompare(b.id)));
    const audit = await db.query<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'play_groups.set' and entity_id = $1",
      [s.id],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].details).toMatchObject({ tournament_id: s.id, groups: 2, schedule_cleared: false });
  });

  it("même composition, ordre différent : aucun changement de groupe", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await setGroups(s, [{ categoryIds: [s.u18] }, { categoryIds: [s.feminine, s.mixte] }]);
    expect(await groupOf(s.mixte)).toBe(g);
    expect(await groupOf(s.feminine)).toBe(g);
  });

  it("séparer le groupe : chaque catégorie retrouve un groupe d'id égal au sien", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    await setGroups(s, singles(s));
    expect((await groupsOf(s)).map((c) => c.play_group_id)).toEqual([s.mixte, s.feminine, s.u18]);
    expect((await playGroups(s)).map((g) => g.id)).toEqual([s.mixte, s.feminine, s.u18].sort());
  });

  it("composition qui oublie, double ou invente une catégorie → PLAY_GROUPS_INVALID", async () => {
    const s = await seedTournament();
    const bad: unknown[] = [
      [{ categoryIds: [s.mixte, s.feminine] }],
      [{ categoryIds: [s.mixte, s.feminine] }, { categoryIds: [s.u18, s.mixte] }],
      [...singles(s), { categoryIds: [crypto.randomUUID()] }],
      [{ categoryIds: [s.mixte, s.feminine] }, { categoryIds: [] }, { categoryIds: [s.u18] }],
      [{ categoryIds: ["pas-un-uuid"] }],
      [{ categoryIds: [s.mixte, s.feminine], finalsMerged: "oui" }, { categoryIds: [s.u18] }],
      { categoryIds: [s.mixte] },
      [],
    ];
    for (const groups of bad)
      await expectRaise(callAs(f.manager54, SET, [s.id, JSON.stringify(groups), false]), "PLAY_GROUPS_INVALID");
    expect((await groupsOf(s)).every((c) => c.play_group_id === c.id)).toBe(true);
  });

  it("autre comité ou anonyme → FORBIDDEN", async () => {
    const s = await seedTournament();
    await expectRaise(callAs(f.manager57, SET, [s.id, JSON.stringify(merged(s)), false]), "FORBIDDEN");
    await expectDenied(callAs(null, SET, [s.id, JSON.stringify(merged(s)), false]));
  });

  it("planning enregistré : refus sans confirmation, suppression du planning avec", async () => {
    const s = await seedTournament();
    await save(s, draft([rot(1, s.versus, s.mixte, [s.m[0], s.m[1]])]));
    await callAs(f.manager54, "select public.publish_schedule($1, $2, $3)", [s.id, await revision(s), JSON.stringify({ version: 1 })]);
    await db.query(
      "update teams set schedule_from_round = 2, schedule_absences = '[[2, null]]' where id = $1",
      [s.m[2]],
    );
    await db.query("insert into tie_draws (tournament_id, play_group_id, category_id, team_ids) values ($1, $2, $2, $3)", [
      s.id,
      s.mixte,
      [s.m[0], s.m[1]],
    ]);

    await expectRaise(callAs(f.manager54, SET, [s.id, JSON.stringify(merged(s)), false]), "PLAY_GROUPS_SCHEDULE_EXISTS");
    expect((await groupsOf(s)).every((c) => c.play_group_id === c.id)).toBe(true);
    expect(await db.query("select 1 from matches where tournament_id = $1", [s.id])).toHaveLength(1);

    await setGroups(s, merged(s), true);
    expect(await groupOf(s.mixte)).toBe(await groupOf(s.feminine));
    for (const table of ["matches", "schedule_days", "schedule_breaks", "schedules", "tie_draws"])
      expect(await db.query(`select 1 from ${table} where tournament_id = $1`, [s.id]), table).toEqual([]);
    expect(
      await one("select schedule_from_round, schedule_absences from teams where id = $1", [s.m[2]]),
    ).toEqual({ schedule_from_round: null, schedule_absences: [] });
    const audit = await one<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'play_groups.set' and entity_id = $1",
      [s.id],
    );
    expect(audit.details).toMatchObject({ groups: 2, schedule_cleared: true });

    // Planning supprimé : plus besoin de confirmation.
    await setGroups(s, singles(s));
    expect((await groupsOf(s)).every((c) => c.play_group_id === c.id)).toBe(true);
  });

  it("résultat saisi ou créneau lancé → PLAY_GROUPS_LOCKED, même avec confirmation", async () => {
    const s = await seedTournament();
    await save(s, draft([rot(1, s.versus, s.mixte, [s.m[0], s.m[1]])]));
    await db.query("update matches set result_locked = true where tournament_id = $1", [s.id]);
    await expectRaise(callAs(f.manager54, SET, [s.id, JSON.stringify(merged(s)), true]), "PLAY_GROUPS_LOCKED");

    const t = await seedTournament();
    await save(t, draft([rot(1, t.versus, t.mixte, [t.m[0], t.m[1]])]));
    await db.query(
      `insert into live_state (tournament_id, launched) values ($1, '[{"kind":"round","round":1,"dayIndex":1}]')`,
      [t.id],
    );
    await expectRaise(callAs(f.manager54, SET, [t.id, JSON.stringify(merged(t)), true]), "PLAY_GROUPS_LOCKED");
    expect(await db.query("select 1 from matches where tournament_id = $1", [t.id])).toHaveLength(1);

    // Forfait déclaré (jour J) : il serait perdu avec le planning.
    const u = await seedTournament();
    await save(u, draft([rot(1, u.versus, u.mixte, [u.m[0], u.m[1]])]));
    await db.query(
      "insert into match_forfeits (match_id, team_id) select id, $2 from matches where tournament_id = $1",
      [u.id, u.m[0]],
    );
    await expectRaise(callAs(f.manager54, SET, [u.id, JSON.stringify(merged(u)), true]), "PLAY_GROUPS_LOCKED");
    expect(await db.query("select 1 from match_forfeits where team_id = $1", [u.m[0]])).toHaveLength(1);
  });

  it("tournoi terminé ou archivé → PLAY_GROUPS_CLOSED", async () => {
    for (const status of ["finished", "archived"]) {
      const s = await seedTournament(status);
      await expectRaise(callAs(f.manager54, SET, [s.id, JSON.stringify(merged(s)), false]), "PLAY_GROUPS_CLOSED");
      expect((await groupsOf(s)).every((c) => c.play_group_id === c.id)).toBe(true);
    }
  });

  it("option de fusion : modifiable sans toucher au planning, refusée si une catégorie du groupe est qualifiée", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await save(s, mergedDraft(s, g));
    await setGroups(s, merged(s, true));
    expect(await one("select finals_merged from play_groups where id = $1", [g])).toEqual({ finals_merged: true });
    expect(await db.query("select 1 from matches where tournament_id = $1", [s.id])).toHaveLength(3);

    // Fusionné jusqu'à la fin : l'unité qualifiée est le groupe (20261225001500).
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [s.id, g, [s.w[0], s.w[1]]],
    );
    await expectRaise(callAs(f.manager54, SET, [s.id, JSON.stringify(merged(s, false)), false]), "PLAY_GROUPS_QUALIFIED");
    // Option inchangée : accepté.
    await setGroups(s, merged(s, true));
    expect(await one("select finals_merged from play_groups where id = $1", [g])).toEqual({ finals_merged: true });
  });
});

describe("planning par groupe", () => {
  it("rencontre d'un groupe fusionné : Mixte contre Féminine acceptée (category_id null)", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await save(s, mergedDraft(s, g));
    const rows = await db.query<{ category_id: string | null; play_group_id: string }>(
      "select category_id, play_group_id from matches where tournament_id = $1",
      [s.id],
    );
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.category_id === null && r.play_group_id === g)).toBe(true);
    // Le groupe seul U18 garde category_id.
    await save(s, { ...mergedDraft(s, g), matches: [...mergedDraft(s, g).matches, rot(2, s.coop, s.u18, s.u)] });
    expect(
      await db.query("select category_id, play_group_id from matches where tournament_id = $1 and category_id is not null", [s.id]),
    ).toEqual([{ category_id: s.u18, play_group_id: s.u18 }]);
  });

  it("équipe d'un autre groupe → SCHEDULE_CATEGORY_MIX ; groupe inconnu → SCHEDULE_INVALID", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await expectRaise(save(s, draft([rot(1, s.versus, g, [s.m[0], s.u[0]])])), "SCHEDULE_CATEGORY_MIX");
    await expectRaise(save(s, draft([rot(1, s.versus, s.u18, [s.u[0], s.w[0]])])), "SCHEDULE_CATEGORY_MIX");
    // L'ancien groupe seul de Mixte n'existe plus.
    await expectRaise(save(s, draft([rot(1, s.versus, s.mixte, [s.m[0], s.m[1]])])), "SCHEDULE_INVALID");
    await expectRaise(save(s, draft([rot(1, s.versus, crypto.randomUUID(), [s.m[0], s.m[1]])])), "SCHEDULE_INVALID");
  });

  it("journée avec Mixte sans Féminine (fusionnées) → SCHEDULE_GROUP_SPLIT_DAY", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    const day = (categoryIds: string[] | null): Day => ({
      dayIndex: 1, date: "2027-04-10", startTime: "13:30", targetEndTime: null, roundCount: 3, categoryIds,
    });
    await expectRaise(save(s, draft([], [day([s.mixte])])), "SCHEDULE_GROUP_SPLIT_DAY");
    await expectRaise(save(s, draft([], [day([s.feminine, s.u18])])), "SCHEDULE_GROUP_SPLIT_DAY");
    await save(s, { ...mergedDraft(s, g), days: [day([s.mixte, s.feminine])] });
    // Un groupe qui ne joue pas ce jour-là : règle existante.
    await expectRaise(
      save(s, draft([rot(1, s.versus, s.u18, s.u)], [day([s.mixte, s.feminine])])),
      "SCHEDULE_CATEGORY_MIX",
    );
  });

  it("équipe passée dans une catégorie d'un autre groupe après planification : enregistrement suivant refusé", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    const d = mergedDraft(s, g);
    await save(s, d);
    // Dans le même groupe : sans effet sur le planning.
    await db.query("update teams set category_id = $2 where id = $1", [s.m[2], s.feminine]);
    await save(s, d);
    // Vers un autre groupe : refusé.
    await db.query("update teams set category_id = $2 where id = $1", [s.m[3], s.u18]);
    await expectRaise(save(s, d), "SCHEDULE_CATEGORY_MIX");
  });

  it("save_schedule_rest : mêmes règles de groupe", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await save(s, mergedDraft(s, g));
    const REST = "select public.save_schedule_rest($1, $2, $3, $4, null) r";
    const rest = async (matches: Record<string, unknown>[]) =>
      callAs(f.manager54, REST, [s.id, await revision(s), 2, JSON.stringify({ matches })]);
    await expectRaise(rest([rot(2, s.versus, g, [s.m[0], s.u[0]])]), "SCHEDULE_CATEGORY_MIX");
    await rest([rot(2, s.versus, g, [s.m[0], s.w[1]]), rot(2, s.coop, s.u18, s.u)]);
    expect(
      await db.query(
        "select category_id, play_group_id from matches where tournament_id = $1 and round = 2 order by category_id nulls first",
        [s.id],
      ),
    ).toEqual([
      { category_id: null, play_group_id: g },
      { category_id: s.u18, play_group_id: s.u18 },
    ]);
  });
});

describe("table de marque : tirage d'égalité, rencontre libre, résultats", () => {
  async function inProgress(s: Seeded, g: string) {
    const d = draft(
      [rot(1, s.versus, g, [s.m[0], s.w[0]]), rot(1, s.coop, g, [s.m[1], s.w[1]])],
      undefined,
      [{ dayIndex: 1, afterRound: 1, kind: "rupture", label: "Rupture", minutes: 20, workshopId: s.rupture, ruptureFormat: "free" }],
    );
    await save(s, d);
    await callAs(f.manager54, "select public.publish_schedule($1, $2, $3)", [s.id, await revision(s), JSON.stringify({ version: 1 })]);
    await db.query("update tournaments set status = 'in_progress' where id = $1", [s.id]);
  }

  it("set_tie_draw : identifiant de groupe, équipes de toutes ses catégories ; draws par groupe", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await inProgress(s, g);
    const DRAW = "select public.set_tie_draw($1, $2, $3)";
    await callAs(f.manager54, DRAW, [s.id, g, [s.w[0], s.m[0]]]);
    expect(await db.query("select play_group_id, category_id, team_ids from tie_draws where tournament_id = $1", [s.id])).toEqual([
      { play_group_id: g, category_id: null, team_ids: [s.w[0], s.m[0]] },
    ]);
    await expectRaise(callAs(f.manager54, DRAW, [s.id, g, [s.u[0], s.m[0]]]), "INVALID_TEAM");
    await expectRaise(callAs(f.manager54, DRAW, [s.id, s.mixte, [s.m[0], s.m[1]]]), "CATEGORY_NOT_FOUND");
    await callAs(f.manager54, DRAW, [s.id, s.u18, [s.u[1], s.u[0]]]);
    expect(
      await one("select category_id from tie_draws where tournament_id = $1 and play_group_id = $2", [s.id, s.u18]),
    ).toEqual({ category_id: s.u18 });

    const payload = (await callAs<{ r: Record<string, unknown> }>(f.manager54, "select public.staff_results($1) r", [s.id]))[0].r;
    expect(payload.draws).toEqual({ [g]: [s.w[0], s.m[0]], [s.u18]: [s.u[1], s.u[0]] });
    const matches = payload.matches as { groupId: string; categoryId: string | null }[];
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((m) => m.groupId === g && m.categoryId === null)).toBe(true);
  });

  it("create_free_match : équipes d'un même groupe, catégories mêlées permises", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await inProgress(s, g);
    const breakId = (await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1", [s.id])).id;
    const FREE = "select public.create_free_match($1, $2, $3, $4) id";
    const id = (await callAs<{ id: string }>(f.manager54, FREE, [s.id, breakId, s.rupture, [s.m[2], s.w[0]]]))[0].id;
    expect(await one("select category_id, play_group_id from matches where id = $1", [id])).toEqual({
      category_id: null,
      play_group_id: g,
    });
    await expectRaise(callAs(f.manager54, FREE, [s.id, breakId, s.rupture, [s.m[3], s.u[0]]]), "FREE_MATCH_INVALID");
    const single = (await callAs<{ id: string }>(f.manager54, FREE, [s.id, breakId, s.rupture, s.u]))[0].id;
    expect(await one("select category_id, play_group_id from matches where id = $1", [single])).toEqual({
      category_id: s.u18,
      play_group_id: s.u18,
    });
  });
});

describe("catégories et duplication", () => {
  it("supprimer une catégorie d'un groupe fusionné à deux : l'autre retrouve son groupe seul", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s));
    const g = await groupOf(s.mixte);
    await db.query("delete from teams where category_id = $1", [s.feminine]);
    await db.query("delete from tournament_categories where id = $1", [s.feminine]);
    expect(await groupOf(s.mixte)).toBe(s.mixte);
    expect((await playGroups(s)).map((p) => p.id)).toEqual([s.mixte, s.u18].sort());
    expect(await db.query("select 1 from play_groups where id = $1", [g])).toEqual([]);
    // Catégorie seule supprimée : son groupe aussi.
    await db.query("delete from teams where category_id = $1", [s.u18]);
    await db.query("delete from tournament_categories where id = $1", [s.u18]);
    expect((await playGroups(s)).map((p) => p.id)).toEqual([s.mixte]);
    // Nouvelle catégorie : groupe seul de même identifiant.
    const added = await one<{ id: string; play_group_id: string }>(
      "insert into tournament_categories (tournament_id, label, play_group_id) values ($1, 'U12', $2) returning id, play_group_id",
      [s.id, s.mixte],
    );
    expect(added.play_group_id).toBe(added.id);
  });

  it("supprimer un tournoi avec un groupe fusionné et un planning", async () => {
    const s = await seedTournament("draft");
    await setGroups(s, merged(s));
    await save(s, mergedDraft(s, await groupOf(s.mixte)));
    await db.query("delete from tournaments where id = $1", [s.id]);
    expect(await db.query("select 1 from play_groups where tournament_id = $1", [s.id])).toEqual([]);
  });

  it("duplicate_tournament copie les groupes et finals_merged", async () => {
    const s = await seedTournament();
    await setGroups(s, merged(s, true));
    const copyId = (
      await callAs<{ id: string }>(
        f.manager54,
        "select public.duplicate_tournament($1, 'Copie groupes', '2028-04-10', '2028-04-11', $2) id",
        [s.id, `copie-${crypto.randomUUID().slice(0, 8)}`],
      )
    )[0].id;
    const cats = await db.query<{ id: string; label: string; play_group_id: string }>(
      "select id, label, play_group_id from tournament_categories where tournament_id = $1 order by sort_order",
      [copyId],
    );
    expect(cats.map((c) => c.label)).toEqual(["Mixte", "Féminine", "U18"]);
    expect(cats[0].play_group_id).toBe(cats[1].play_group_id);
    expect(cats[2].play_group_id).toBe(cats[2].id);
    expect(await db.query("select id, finals_merged from play_groups where tournament_id = $1 order by finals_merged", [copyId])).toEqual([
      { id: cats[2].id, finals_merged: false },
      { id: cats[0].play_group_id, finals_merged: true },
    ]);
    expect(await groupOf(s.mixte)).not.toBe(cats[0].play_group_id);
  });
});

describe("droits", () => {
  it("set_play_groups exécutable par authenticated, pas par anon ; play_groups non modifiable directement", async () => {
    const fn = await db.query<{ anon_x: boolean; auth_x: boolean }>(`
      select has_function_privilege('anon', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute') anon_x,
        has_function_privilege('authenticated', 'public.set_play_groups(uuid, jsonb, boolean)', 'execute') auth_x`);
    expect(fn).toEqual([{ anon_x: false, auth_x: true }]);
    const tbl = await db.query<{ anon_any: boolean; auth_sel: boolean; auth_write: boolean; svc_write: boolean; rls: boolean }>(`
      select has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
          or has_table_privilege('anon', c.oid, 'delete, truncate, trigger') anon_any,
        has_table_privilege('authenticated', c.oid, 'select') auth_sel,
        has_any_column_privilege('authenticated', c.oid, 'insert, update, references')
          or has_table_privilege('authenticated', c.oid, 'delete, truncate, trigger') auth_write,
        has_any_column_privilege('service_role', c.oid, 'insert, update')
          or has_table_privilege('service_role', c.oid, 'delete') svc_write,
        c.relrowsecurity rls
      from pg_class c where c.oid = 'public.play_groups'::regclass`);
    expect(tbl).toEqual([{ anon_any: false, auth_sel: true, auth_write: false, svc_write: false, rls: true }]);
    // Groupe d'une catégorie : jamais modifié en direct par le chargé.
    const col = await db.query<{ upd: boolean }>(
      "select has_column_privilege('authenticated', 'public.tournament_categories', 'play_group_id', 'update') upd",
    );
    expect(col).toEqual([{ upd: false }]);
    for (const fn of ["_group_qualified(uuid, uuid)", "_group_category(uuid)"]) {
      const r = await db.query<{ x: boolean }>(
        `select has_function_privilege('authenticated', 'public.${fn}', 'execute') x`,
      );
      expect(r, fn).toEqual([{ x: false }]);
    }
  });

  it("RLS : seul le chargé du tournoi lit ses groupes", async () => {
    const s = await seedTournament("registration_open");
    const sel = "select id from play_groups where tournament_id = $1";
    expect(await asUser(f.manager54, (q) => q(sel, [s.id]))).toHaveLength(3);
    expect(await asUser(f.manager57, (q) => q(sel, [s.id]))).toHaveLength(0);
    await expectDenied(asUser(null, (q) => q(sel, [s.id])));
    await expectDenied(
      asUser(f.manager54, (q) => q("update tournament_categories set play_group_id = $2 where id = $1", [s.mixte, s.u18])),
    );
    // Les autres colonnes restent modifiables.
    expect(
      await asUser(f.manager54, (q) => q("update tournament_categories set label = 'Mixte 2' where id = $1 returning id", [s.mixte])),
    ).toHaveLength(1);
  });
});

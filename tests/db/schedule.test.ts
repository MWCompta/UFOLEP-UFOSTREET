import { beforeAll, describe, expect, it } from "vitest";
import { generateStaffToken, hashStaffToken } from "@/domain/staff/token";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

type Fixtures = {
  manager54: string;
  manager57: string;
  c54: string;
  c57: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
  ruptureActivity: string;
};

type Seeded = {
  id: string;
  slug: string;
  catA: string;
  catB: string;
  versus: string; // en rotation, règle versus
  coop: string; // en rotation, règle cooperation (trio permis)
  off: string; // hors rotation
  rupture: string; // famille Rupture, hors rotation
  teams: string[]; // 6 équipes confirmées de la catégorie A (numéros 1 à 6)
  teamB: string; // équipe confirmée de la catégorie B
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function seedTournament(opts: { status?: string; committee?: string; days?: 1 | 2 } = {}): Promise<Seeded> {
  const settings = {
    registration: {
      online: true, closesAt: null, maxTeams: null, waitlist: true, minPlayers: 3, maxPlayers: 8,
      requireImageConsent: false, requireAffiliation: false, requireReferentPhone: false,
    },
    defaultDurationMinutes: 10, ruptures: 2, storyChallenge: true, coachCards: true, forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const slug = `p-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi planning', 'rdv', '2027-04-10', $5, $6, '{"mode":"final"}', $7)
     returning id`,
    [
      opts.committee ?? f.c54, f.programId, f.seasonId, slug,
      opts.days === 1 ? "2027-04-10" : "2027-04-11",
      JSON.stringify(settings), opts.status === "archived" ? "finished" : (opts.status ?? "registration_closed"),
    ],
  );
  const cat = async (label: string) =>
    (await one<{ id: string }>("insert into tournament_categories (tournament_id, label) values ($1, $2) returning id", [t.id, label])).id;
  const catA = await cat("11-14 ans");
  const catB = await cat("15-17 ans");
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
  const off = await ws(f.classicActivity, "Atelier annexe", '{"type":"versus"}', false);
  const rupture = await ws(f.ruptureActivity, "Agilité", '{"type":"winners","winner":3,"other":0}', false);
  const team = async (categoryId: string, status: string, n: number) =>
    (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', $5, 'online') returning id`,
        [t.id, categoryId, n, `Les Équipes ${n} ${crypto.randomUUID().slice(0, 6)}`, status],
      )
    ).id;
  const teams: string[] = [];
  for (let i = 1; i <= 6; i++) teams.push(await team(catA, "confirmed", i));
  const teamB = await team(catB, "confirmed", 7);
  // Archivé (module 6c) : plus rien ne s'y ajoute, on archive après la mise en place.
  if (opts.status === "archived") await db.query("update tournaments set status = 'archived' where id = $1", [t.id]);
  return { id: t.id, slug, catA, catB, versus, coop, off, rupture, teams, teamB };
}

type Day = { dayIndex: number; date: string; startTime: string; targetEndTime: string | null; roundCount: number; categoryIds: string[] | null };
type Match = Record<string, unknown>;
type Draft = { settings: Record<string, unknown>; roundMinutes: number; days: Day[]; breaks: Record<string, unknown>[]; matches: Match[] };

const T = (teamId: string, position: number) => ({ teamId, position });

function draft(over: Partial<Draft> = {}): Draft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 42 },
    roundMinutes: 12,
    days: [{ dayIndex: 1, date: "2027-04-10", startTime: "13:30", targetEndTime: "17:00", roundCount: 3, categoryIds: null }],
    breaks: [],
    matches: [],
    ...over,
  };
}

function rot(s: Seeded, round: number, workshop: string, teams: string[], category = s.catA): Match {
  return { phase: "rotation", round, workshopId: workshop, categoryId: category, teams: teams.map((id, i) => T(id, i + 1)) };
}

/** Planning valide : 2 rencontres au tour 1, 1 au tour 2. */
function validDraft(s: Seeded): Draft {
  return draft({
    matches: [
      rot(s, 1, s.versus, [s.teams[0], s.teams[1]]),
      rot(s, 1, s.coop, [s.teams[2], s.teams[3]]),
      rot(s, 2, s.versus, [s.teams[0], s.teams[2]]),
    ],
  });
}

const SAVE = "select public.save_schedule($1, $2, $3) r";

async function save(userId: string, s: Seeded, expected: number, d: Draft): Promise<number> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<{ r: number }>(SAVE, [s.id, expected, JSON.stringify(d)]);
    await tx.commit();
    return rows[0].r;
  } finally {
    await tx.rollback();
  }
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

const counts = async (s: Seeded) =>
  one<{ days: number; breaks: number; matches: number; match_teams: number }>(
    `select (select count(*)::int from schedule_days where tournament_id = $1) days,
            (select count(*)::int from schedule_breaks where tournament_id = $1) breaks,
            (select count(*)::int from matches where tournament_id = $1) matches,
            (select count(*)::int from match_teams mt join matches m on m.id = mt.match_id where m.tournament_id = $1) match_teams`,
    [s.id],
  );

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
  f = { manager54, manager57, c54, c57, programId, seasonId, classicActivity, ruptureActivity };
});

describe("catalogue : formats de rupture et ateliers en rotation", () => {
  it("pré-réglages du catalogue officiel", async () => {
    const rows = await db.query<{ name: string; rupture_format: string }>(
      `select name, rupture_format from activities
       where committee_id is null and family_id = 'rupture' order by name`,
    );
    expect(rows).toEqual([
      { name: "1 contre 1", rupture_format: "duels" },
      { name: "Agilité", rupture_format: "together" },
      { name: "Parkour/Workout", rupture_format: "together" },
      { name: "Talent UFO STREET", rupture_format: "passages" },
    ]);
    const other = await db.query(
      "select 1 from activities where family_id <> 'rupture' and rupture_format <> 'together'",
    );
    expect(other).toEqual([]);
  });

  it("rupture_format n'accepte que les quatre formats", async () => {
    await expect(
      db.query("update activities set rupture_format = 'x' where name = 'Agilité' and committee_id is null"),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("un atelier copié par duplication garde in_rotation", async () => {
    const s = await seedTournament();
    const copyId = (
      await callAs<{ id: string }>(f.manager54, "select public.duplicate_tournament($1, 'Copie planning', '2028-04-10', '2028-04-11', $2) id", [
        s.id,
        `copie-${crypto.randomUUID().slice(0, 8)}`,
      ])
    )[0].id;
    const rows = await db.query<{ label: string; in_rotation: boolean }>(
      "select label, in_rotation from workshops where tournament_id = $1 order by label",
      [copyId],
    );
    expect(rows).toEqual([
      { label: "Agilité", in_rotation: false },
      { label: "Atelier annexe", in_rotation: false },
      { label: "Foot à 5", in_rotation: true },
      { label: "Relais", in_rotation: true },
    ]);
  });
});

describe("save_schedule : enregistrement", () => {
  it("planning valide : révision 1 et lignes créées (jours, blocs, rencontres, équipes)", async () => {
    const s = await seedTournament();
    const d = validDraft(s);
    d.breaks = [
      { dayIndex: 1, afterRound: 2, kind: "rupture", label: "Agilité", minutes: 15, workshopId: s.rupture, ruptureFormat: "together", sortOrder: 1 },
      { dayIndex: 1, afterRound: 3, kind: "snack", label: "Goûter", minutes: 20, sortOrder: 2 },
    ];
    d.matches.push({
      phase: "rupture",
      breakIndex: 0,
      workshopId: s.rupture,
      categoryId: s.catA,
      teams: s.teams.map((id, i) => ({ teamId: id, position: i + 1, plannedAt: `2027-04-10T15:0${i}:00+02:00` })),
    });
    expect(await save(f.manager54, s, 0, d)).toBe(1);
    expect(await counts(s)).toEqual({ days: 1, breaks: 2, matches: 4, match_teams: 12 });

    const sch = await one<Record<string, unknown>>(
      "select revision, status, round_minutes, scenario, odd_team_mode, seed, settings, published_version, published_snapshot from schedules where tournament_id = $1",
      [s.id],
    );
    expect(sch).toMatchObject({
      revision: 1, status: "draft", round_minutes: 12, scenario: "single_day", odd_team_mode: "bye",
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 42 }, published_version: 0, published_snapshot: null,
    });
    expect(Number(sch.seed)).toBe(42);
    const rup = await one<{ break_id: string; rupture_format: string; kind: string }>(
      `select m.break_id, b.rupture_format, b.kind from matches m join schedule_breaks b on b.id = m.break_id
       where m.tournament_id = $1 and m.phase = 'rupture'`,
      [s.id],
    );
    expect(rup).toMatchObject({ rupture_format: "together", kind: "rupture" });
    const planned = await db.query<{ position: number; planned_at: Date | null }>(
      `select mt.position, mt.planned_at from match_teams mt join matches m on m.id = mt.match_id
       where m.phase = 'rupture' and m.tournament_id = $1 order by 1`,
      [s.id],
    );
    expect(planned.map((p) => p.position)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(planned[0].planned_at?.toISOString()).toBe("2027-04-10T13:00:00.000Z");
    const m = await one<{ result_locked: boolean; status: string }>(
      "select result_locked, status from matches where tournament_id = $1 limit 1",
      [s.id],
    );
    expect(m).toEqual({ result_locked: false, status: "planned" });
  });

  it("le format de rupture absent prend le pré-réglage de l'activité", async () => {
    const s = await seedTournament();
    const d = draft({
      breaks: [{ dayIndex: 1, afterRound: 0, kind: "rupture", label: "Agilité", minutes: 15, workshopId: s.rupture, sortOrder: 1 }],
      matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]])],
    });
    await save(f.manager54, s, 0, d);
    expect((await one<{ rupture_format: string }>("select rupture_format from schedule_breaks where tournament_id = $1", [s.id])).rupture_format).toBe("together");
  });

  it("révision périmée : SCHEDULE_STALE sans changement ; la bonne révision remplace tout", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    const before = await counts(s);
    await expectRaise(save(f.manager54, s, 0, draft({ matches: [rot(s, 3, s.versus, [s.teams[4], s.teams[5]])] })), "SCHEDULE_STALE");
    expect(await counts(s)).toEqual(before);
    expect((await one<{ revision: number }>("select revision from schedules where tournament_id = $1", [s.id])).revision).toBe(1);

    expect(await save(f.manager54, s, 1, draft({ matches: [rot(s, 3, s.versus, [s.teams[4], s.teams[5]])] }))).toBe(2);
    expect(await counts(s)).toEqual({ days: 1, breaks: 0, matches: 1, match_teams: 2 });
  });

  it("un jour à 0 tour est accepté (temps forts seulement)", async () => {
    const s = await seedTournament();
    const d = validDraft(s);
    d.days.push({ dayIndex: 2, date: "2027-04-11", startTime: "10:00", targetEndTime: null, roundCount: 0, categoryIds: null });
    d.breaks = [{ dayIndex: 2, afterRound: 3, kind: "show", label: "Show", minutes: 30, sortOrder: 1 }];
    expect(await save(f.manager54, s, 0, d)).toBe(1);
    expect((await counts(s)).days).toBe(2);
  });

  it("date hors de la période du tournoi : SCHEDULE_DAY_OUT_OF_RANGE", async () => {
    const s = await seedTournament();
    const d = validDraft(s);
    d.days[0].date = "2027-04-12";
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_DAY_OUT_OF_RANGE");
    d.days[0].date = "2027-04-09";
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_DAY_OUT_OF_RANGE");
  });

  it("tour hors 1..N : SCHEDULE_ROUND_OUT_OF_RANGE (rencontre ou bloc)", async () => {
    const s = await seedTournament();
    await expectRaise(save(f.manager54, s, 0, draft({ matches: [rot(s, 4, s.versus, [s.teams[0], s.teams[1]])] })), "SCHEDULE_ROUND_OUT_OF_RANGE");
    await expectRaise(save(f.manager54, s, 0, draft({ matches: [rot(s, 0, s.versus, [s.teams[0], s.teams[1]])] })), "SCHEDULE_ROUND_OUT_OF_RANGE");
    await expectRaise(
      save(f.manager54, s, 0, draft({ breaks: [{ dayIndex: 1, afterRound: 4, kind: "pause", label: "Pause", minutes: 5, sortOrder: 1 }] })),
      "SCHEDULE_ROUND_OUT_OF_RANGE",
    );
  });

  it("bloc : tour d'une autre journée refusé, fin de la veille = début de journée accepté", async () => {
    const s = await seedTournament();
    const two = (afterRound: number, dayIndex: number) => {
      const d = validDraft(s);
      d.days = [
        { dayIndex: 1, date: "2027-04-10", startTime: "13:30", targetEndTime: null, roundCount: 2, categoryIds: null },
        { dayIndex: 2, date: "2027-04-11", startTime: "10:00", targetEndTime: null, roundCount: 1, categoryIds: null },
      ];
      d.breaks = [{ dayIndex, afterRound, kind: "pause", label: "Pause", minutes: 5, sortOrder: 1 }];
      return d;
    };
    await expectRaise(save(f.manager54, s, 0, two(3, 1)), "SCHEDULE_ROUND_OUT_OF_RANGE");
    await expectRaise(save(f.manager54, s, 0, two(0, 2)), "SCHEDULE_ROUND_OUT_OF_RANGE");
    await expectRaise(save(f.manager54, s, 0, two(1, 2)), "SCHEDULE_ROUND_OUT_OF_RANGE");
    expect(await save(f.manager54, s, 0, two(0, 1))).toBe(1);
    expect(await save(f.manager54, s, 1, two(2, 2))).toBe(2);
    expect(await save(f.manager54, s, 2, two(3, 2))).toBe(3);
  });

  it("équipe deux fois dans le même bloc de rupture : SCHEDULE_TEAM_TWICE_IN_ROUND", async () => {
    const s = await seedTournament();
    const d = draft({
      breaks: [{ dayIndex: 1, afterRound: 1, kind: "rupture", label: "Agilité", minutes: 10, workshopId: s.rupture, ruptureFormat: "duels", sortOrder: 1 }],
      matches: [
        { phase: "rupture", breakIndex: 0, workshopId: s.rupture, categoryId: s.catA, teams: [T(s.teams[0], 1), T(s.teams[1], 2)] },
        { phase: "rupture", breakIndex: 0, workshopId: s.rupture, categoryId: s.catA, teams: [T(s.teams[1], 1), T(s.teams[2], 2)] },
      ],
    });
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_TEAM_TWICE_IN_ROUND");
  });

  it("atelier planifié : suppression refusée par clé étrangère (23503) ; tournoi brouillon avec planning supprimable", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    await expect(db.query("delete from workshops where id = $1", [s.versus])).rejects.toMatchObject({ code: "23503" });
    await db.query("delete from workshops where id = $1", [s.off]);

    const dt = await seedTournament({ status: "draft" });
    await save(f.manager54, dt, 0, validDraft(dt));
    const tx = await beginAsUser(f.manager54);
    try {
      await tx.q("delete from tournaments where id = $1", [dt.id]);
      await tx.commit();
    } finally {
      await tx.rollback();
    }
    expect(await one("select count(*)::int n from tournaments where id = $1", [dt.id])).toEqual({ n: 0 });
    expect(await one("select count(*)::int n from matches where tournament_id = $1", [dt.id])).toEqual({ n: 0 });
  });

  it("aucun jour : SCHEDULE_EMPTY ; charge utile illisible : SCHEDULE_INVALID", async () => {
    const s = await seedTournament();
    await expectRaise(save(f.manager54, s, 0, draft({ days: [] })), "SCHEDULE_EMPTY");
    await expectRaise(save(f.manager54, s, 0, draft({ roundMinutes: 0 })), "SCHEDULE_INVALID");
    await expectRaise(
      callAs(f.manager54, SAVE, [s.id, 0, JSON.stringify({ settings: "x", days: "y" })]),
      "SCHEDULE_INVALID",
    );
  });
});

describe("save_schedule : contraintes dures", () => {
  it("équipe deux fois au même tour : SCHEDULE_TEAM_TWICE_IN_ROUND", async () => {
    const s = await seedTournament();
    const d = draft({
      matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]]), rot(s, 1, s.coop, [s.teams[1], s.teams[2]])],
    });
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_TEAM_TWICE_IN_ROUND");
    await expectRaise(
      save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[0]])] })),
      "SCHEDULE_TEAM_TWICE_IN_ROUND",
    );
    expect(await counts(s)).toEqual({ days: 0, breaks: 0, matches: 0, match_teams: 0 });
  });

  it("deux rencontres sur le même atelier au même tour : SCHEDULE_WORKSHOP_TWICE_IN_ROUND", async () => {
    const s = await seedTournament();
    const d = draft({
      matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]]), rot(s, 1, s.versus, [s.teams[2], s.teams[3]])],
    });
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_WORKSHOP_TWICE_IN_ROUND");
  });

  it("deux catégories dans une rencontre : SCHEDULE_CATEGORY_MIX", async () => {
    const s = await seedTournament();
    await expectRaise(
      save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teamB])] })),
      "SCHEDULE_CATEGORY_MIX",
    );
  });

  it("catégorie qui ne joue pas ce jour-là : SCHEDULE_CATEGORY_MIX", async () => {
    const s = await seedTournament();
    const d = draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]])] });
    d.days[0].categoryIds = [s.catB];
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_CATEGORY_MIX");
    d.days[0].categoryIds = [s.catA];
    expect(await save(f.manager54, s, 0, d)).toBe(1);
  });

  it("rencontre à trois : refusée sur un atelier versus, permise sinon", async () => {
    const s = await seedTournament();
    const three = [s.teams[0], s.teams[1], s.teams[2]];
    await expectRaise(save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.versus, three)] })), "SCHEDULE_TRIO_NOT_ALLOWED");
    expect(await save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.coop, three)] }))).toBe(1);
    await expectRaise(
      save(f.manager54, s, 1, draft({ matches: [rot(s, 1, s.coop, [s.teams[0], s.teams[1], s.teams[2], s.teams[3]])] })),
      "SCHEDULE_TEAM_INVALID",
    );
  });

  it("atelier hors rotation, d'un autre tournoi ou inconnu en phase rotation : SCHEDULE_WORKSHOP_INVALID", async () => {
    const s = await seedTournament();
    const other = await seedTournament();
    for (const ws of [s.off, s.rupture, other.versus, crypto.randomUUID()]) {
      await expectRaise(
        save(f.manager54, s, 0, draft({ matches: [rot(s, 1, ws, [s.teams[0], s.teams[1]])] })),
        "SCHEDULE_WORKSHOP_INVALID",
      );
    }
  });

  it("rupture sur un atelier hors famille Rupture : SCHEDULE_WORKSHOP_INVALID (bloc ou rencontre)", async () => {
    const s = await seedTournament();
    await expectRaise(
      save(f.manager54, s, 0, draft({ breaks: [{ dayIndex: 1, afterRound: 1, kind: "rupture", label: "Foot", minutes: 10, workshopId: s.versus, ruptureFormat: "together", sortOrder: 1 }] })),
      "SCHEDULE_WORKSHOP_INVALID",
    );
    await expectRaise(
      save(f.manager54, s, 0, draft({ breaks: [{ dayIndex: 1, afterRound: 1, kind: "rupture", label: "Sans atelier", minutes: 10, sortOrder: 1 }] })),
      "SCHEDULE_WORKSHOP_INVALID",
    );
    // Rencontre de rupture rattachée à un bloc dont l'atelier est valide, mais sur un autre atelier.
    const d = draft({
      breaks: [{ dayIndex: 1, afterRound: 1, kind: "rupture", label: "Agilité", minutes: 10, workshopId: s.rupture, ruptureFormat: "together", sortOrder: 1 }],
      matches: [{ phase: "rupture", breakIndex: 0, workshopId: s.versus, categoryId: s.catA, teams: [T(s.teams[0], 1), T(s.teams[1], 2)] }],
    });
    await expectRaise(save(f.manager54, s, 0, d), "SCHEDULE_WORKSHOP_INVALID");
  });

  it("équipe refusée, en attente, d'un autre tournoi : SCHEDULE_TEAM_INVALID", async () => {
    const s = await seedTournament();
    const other = await seedTournament();
    for (const status of ["rejected", "pending", "waitlisted"]) {
      await db.query("update teams set status = $1 where id = $2", [status, s.teams[1]]);
      await expectRaise(
        save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]])] })),
        "SCHEDULE_TEAM_INVALID",
      );
    }
    await expectRaise(
      save(f.manager54, s, 0, draft({ matches: [rot(s, 1, s.versus, [s.teams[0], other.teams[0]])] })),
      "SCHEDULE_TEAM_INVALID",
    );
  });

  it("équipe « present » acceptée ; forfait accepté seulement si déjà au planning", async () => {
    const s = await seedTournament();
    await db.query("update teams set status = 'present' where id = $1", [s.teams[1]]);
    const d = draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]])] });
    expect(await save(f.manager54, s, 0, d)).toBe(1);

    await db.query("update teams set status = 'forfeit' where id = $1", [s.teams[1]]);
    // Déjà au planning : reste.
    expect(await save(f.manager54, s, 1, d)).toBe(2);
    // Absente du planning précédent : refusée.
    await db.query("update teams set status = 'forfeit' where id = $1", [s.teams[3]]);
    const d2 = draft({ matches: [rot(s, 1, s.versus, [s.teams[0], s.teams[1]]), rot(s, 1, s.coop, [s.teams[2], s.teams[3]])] });
    await expectRaise(save(f.manager54, s, 2, d2), "SCHEDULE_TEAM_INVALID");
  });

  it("résultat déjà saisi : SCHEDULE_RESULTS_LOCKED", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    await db.query("update matches set result_locked = true where id = (select id from matches where tournament_id = $1 limit 1)", [s.id]);
    await expectRaise(save(f.manager54, s, 1, validDraft(s)), "SCHEDULE_RESULTS_LOCKED");
    expect((await counts(s)).matches).toBe(3);
  });

  it("tournoi terminé ou archivé : SCHEDULE_TOURNAMENT_CLOSED", async () => {
    for (const status of ["finished", "archived"]) {
      const s = await seedTournament({ status });
      await expectRaise(save(f.manager54, s, 0, validDraft(s)), "SCHEDULE_TOURNAMENT_CLOSED");
    }
  });

  it("droits : chargé d'un autre comité FORBIDDEN, anonyme refusé", async () => {
    const s = await seedTournament();
    await expectRaise(save(f.manager57, s, 0, validDraft(s)), "FORBIDDEN");
    await expectDenied(callAs(null, SAVE, [s.id, 0, JSON.stringify(validDraft(s))]));
    await expectRaise(save(f.manager54, { ...s, id: crypto.randomUUID() }, 0, validDraft(s)), "FORBIDDEN");
    expect(await counts(s)).toEqual({ days: 0, breaks: 0, matches: 0, match_teams: 0 });
  });

  it("lecture directe : chargé du comité seulement (RLS), jamais anonyme", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    expect(await callAs(f.manager54, "select id from matches where tournament_id = $1", [s.id])).toHaveLength(3);
    expect(await callAs(f.manager57, "select id from matches where tournament_id = $1", [s.id])).toEqual([]);
    expect(await callAs(f.manager57, "select tournament_id from schedules where tournament_id = $1", [s.id])).toEqual([]);
    expect(await callAs(f.manager57, "select match_id from match_teams", [])).toEqual([]);
    await expectDenied(callAs(null, "select id from matches", []));
  });
});

describe("publication", () => {
  const PUBLISH = "select public.publish_schedule($1, $2, $3) v";
  const snap = (n: number) => ({ version: n, days: [{ dayIndex: 1, rounds: [] }] });

  it("refus : tournoi brouillon, planning vide, droits", async () => {
    const draftT = await seedTournament({ status: "draft" });
    await save(f.manager54, draftT, 0, validDraft(draftT));
    await expectRaise(callAs(f.manager54, PUBLISH, [draftT.id, 1, JSON.stringify(snap(1))]), "SCHEDULE_TOURNAMENT_DRAFT");

    const empty = await seedTournament();
    await expectRaise(callAs(f.manager54, PUBLISH, [empty.id, 0, JSON.stringify(snap(1))]), "SCHEDULE_EMPTY");
    await save(f.manager54, empty, 0, draft());
    await expectRaise(callAs(f.manager54, PUBLISH, [empty.id, 1, JSON.stringify(snap(1))]), "SCHEDULE_EMPTY");

    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    await expectRaise(callAs(f.manager57, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]), "FORBIDDEN");
    await expectDenied(callAs(null, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]));
    await expectRaise(callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify([1])]), "SCHEDULE_INVALID");
  });

  it("tournoi terminé ou archivé : SCHEDULE_TOURNAMENT_CLOSED, sans changement", async () => {
    for (const status of ["finished", "archived"]) {
      const s = await seedTournament();
      await save(f.manager54, s, 0, validDraft(s));
      for (const step of ["in_progress", "finished", "archived"]) {
        await db.query("update tournaments set status = $2 where id = $1", [s.id, step]);
        if (step === status) break;
      }
      await expectRaise(callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]), "SCHEDULE_TOURNAMENT_CLOSED");
      expect(await one("select status, published_version, published_snapshot from schedules where tournament_id = $1", [s.id])).toEqual({
        status: "draft", published_version: 0, published_snapshot: null,
      });
    }
  });

  it("cycle complet : version 1, brouillon après modification (version publiée servie), republication, dépublication", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    expect(await callAs(null, "select public.public_schedule($1) r", [s.slug])).toEqual([{ r: null }]);

    expect((await callAs<{ v: number }>(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]))[0].v).toBe(1);
    const pub = (await callAs<{ r: { version: number; publishedAt: string; snapshot: unknown } }>(null, "select public.public_schedule($1) r", [s.slug]))[0].r;
    expect(pub.version).toBe(1);
    expect(pub.snapshot).toEqual(snap(1));
    expect(new Date(pub.publishedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await one<{ status: string }>("select status from schedules where tournament_id = $1", [s.id])).status).toBe("published");

    // Modification après publication : brouillon, mais le public voit toujours la version 1.
    const d = validDraft(s);
    d.matches.push(rot(s, 3, s.versus, [s.teams[4], s.teams[5]]));
    expect(await save(f.manager54, s, 1, d)).toBe(2);
    expect((await one<{ status: string; published_version: number }>("select status, published_version from schedules where tournament_id = $1", [s.id]))).toEqual({ status: "draft", published_version: 1 });
    const still = (await callAs<{ r: { version: number; snapshot: unknown } }>(null, "select public.public_schedule($1) r", [s.slug]))[0].r;
    expect(still.version).toBe(1);
    expect(still.snapshot).toEqual(snap(1));

    expect((await callAs<{ v: number }>(f.manager54, PUBLISH, [s.id, 2, JSON.stringify(snap(2))]))[0].v).toBe(2);
    expect((await callAs<{ r: { version: number } }>(f.manager54, "select public.public_schedule($1) r", [s.slug]))[0].r.version).toBe(2);

    await expectRaise(callAs(f.manager57, "select public.unpublish_schedule($1)", [s.id]), "FORBIDDEN");
    await callAs(f.manager54, "select public.unpublish_schedule($1)", [s.id]);
    expect(await callAs(null, "select public.public_schedule($1) r", [s.slug])).toEqual([{ r: null }]);
    // Idempotent.
    await callAs(f.manager54, "select public.unpublish_schedule($1)", [s.id]);
    // La numérotation continue après dépublication.
    expect((await callAs<{ v: number }>(f.manager54, PUBLISH, [s.id, 2, JSON.stringify(snap(3))]))[0].v).toBe(3);
  });

  it("un tournoi en brouillon ne sert rien, même avec un instantané ; slug inconnu : null", async () => {
    const s = await seedTournament({ status: "draft" });
    await save(f.manager54, s, 0, validDraft(s));
    await db.query(
      "update schedules set published_snapshot = $2, published_version = 1, published_at = now() where tournament_id = $1",
      [s.id, JSON.stringify(snap(1))],
    );
    expect(await callAs(null, "select public.public_schedule($1) r", [s.slug])).toEqual([{ r: null }]);
    expect(await callAs(f.manager54, "select public.staff_schedule($1) r", [s.id])).toEqual([{ r: null }]);
    expect(await callAs(null, "select public.public_schedule('inconnu-xyz') r", [])).toEqual([{ r: null }]);
  });

  it("staff_schedule : staff du tournoi et chargé oui, staff d'un autre tournoi non, anonyme non", async () => {
    const s = await seedTournament();
    const other = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    await callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]);

    const staffOf = async (t: Seeded) => {
      const token = generateStaffToken();
      await callAs(f.manager54, "select public.create_staff_token($1, $2, 'Accueil', 'scorer', '{}', null)", [t.id, await hashStaffToken(token)]);
      const u = await createUser({ anonymous: true });
      await callAs(u, "select public.redeem_staff_token($1, 'Samir')", [token]);
      return u;
    };
    const staff = await staffOf(s);
    const staffOther = await staffOf(other);
    const SS = "select public.staff_schedule($1) r";
    const r = (await callAs<{ r: { version: number; snapshot: unknown } }>(staff, SS, [s.id]))[0].r;
    expect(r.version).toBe(1);
    expect(r.snapshot).toEqual(snap(1));
    expect((await callAs<{ r: { version: number } }>(f.manager54, SS, [s.id]))[0].r.version).toBe(1);
    await expectRaise(callAs(staffOther, SS, [s.id]), "FORBIDDEN");
    await expectRaise(callAs(f.manager57, SS, [s.id]), "FORBIDDEN");
    await expectDenied(callAs(null, SS, [s.id]));

    await callAs(f.manager54, "select public.unpublish_schedule($1)", [s.id]);
    expect(await callAs(staff, SS, [s.id])).toEqual([{ r: null }]);
  });

  it("publication liée à la révision : instantané périmé refusé sans changement", async () => {
    const s = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    await save(f.manager54, s, 1, validDraft(s));
    await expectRaise(callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]), "SCHEDULE_STALE");
    await expectRaise(callAs(f.manager54, PUBLISH, [s.id, null, JSON.stringify(snap(1))]), "SCHEDULE_STALE");
    expect(await one("select status, published_version, published_revision, published_snapshot from schedules where tournament_id = $1", [s.id])).toEqual({
      status: "draft", published_version: 0, published_revision: 0, published_snapshot: null,
    });
    await callAs(f.manager54, PUBLISH, [s.id, 2, JSON.stringify(snap(1))]);
    expect(await one("select status, published_revision from schedules where tournament_id = $1", [s.id])).toEqual({ status: "published", published_revision: 2 });
    await save(f.manager54, s, 2, validDraft(s));
    expect(await one("select status, revision, published_revision from schedules where tournament_id = $1", [s.id])).toEqual({ status: "draft", revision: 3, published_revision: 2 });
  });

  it("instantané : clés hors liste et équipes étrangères ou refusées : SCHEDULE_INVALID", async () => {
    const s = await seedTournament();
    const other = await seedTournament();
    await save(f.manager54, s, 0, validDraft(s));
    const bad = async (snapshot: unknown) =>
      expectRaise(callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snapshot)]), "SCHEDULE_INVALID");
    await bad({ version: 1, secret: "x" });
    await bad({ matches: [{ teams: [{ teamId: other.teams[0] }] }] });
    await bad({ matches: [{ teamIds: [s.teams[0], other.teams[1]] }] });
    await bad({ matches: [{ teamId: 12 }] });
    await db.query("update teams set status = 'rejected' where id = $1", [s.teams[5]]);
    await bad({ matches: [{ teams: [{ teamId: s.teams[5] }] }] });
    expect(await one("select published_version from schedules where tournament_id = $1", [s.id])).toEqual({ published_version: 0 });
    await callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify({ version: 1, matches: [{ teamIds: [s.teams[0], s.teams[1]], teams: [{ teamId: s.teams[2] }] }] })]);
  });

  it("journal d'audit : identifiants et compteurs, ni nom d'équipe ni donnée de joueur·se", async () => {
    const s = await seedTournament();
    await db.query(
      `insert into players (team_id, last_name, first_name, birth_date, street, postal_code, city, parental_consent, image_consent)
       values ($1, 'Zaboulon', 'Prénomsecret', '2014-05-12', 'rue des Lilas', '54000', 'Nancy', true, true)`,
      [s.teams[0]],
    );
    await save(f.manager54, s, 0, validDraft(s));
    await callAs(f.manager54, PUBLISH, [s.id, 1, JSON.stringify(snap(1))]);
    await callAs(f.manager54, "select public.unpublish_schedule($1)", [s.id]);
    const rows = await db.query<{ action: string; actor_id: string; details: Record<string, unknown> }>(
      "select action, actor_id, details from audit_log where action like 'schedule.%' and details->>'tournament_id' = $1 order by id",
      [s.id],
    );
    expect(rows.map((r) => r.action)).toEqual(["schedule.saved", "schedule.published", "schedule.unpublished"]);
    expect(rows.every((r) => r.actor_id === f.manager54)).toBe(true);
    expect(rows[0].details).toMatchObject({ tournament_id: s.id, revision: 1, days: 1, breaks: 0, matches: 3 });
    expect(rows[1].details).toMatchObject({ tournament_id: s.id, version: 1 });
    const text = JSON.stringify(rows);
    const names = await db.query<{ name: string }>("select name from teams where tournament_id = $1", [s.id]);
    for (const n of names) expect(text).not.toContain(n.name);
    expect(text).not.toContain("Zaboulon");
    expect(text).not.toContain("Prénomsecret");
    expect(text).not.toContain("snapshot");
  });
});

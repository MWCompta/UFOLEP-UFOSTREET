import { beforeAll, describe, expect, it } from "vitest";
import { editDeadline } from "@/domain/ranking/deadlines";
import { buildSnapshot, type PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectDenied, expectRaise, waitForLockWait } from "./harness";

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
  slug: string;
  catA: string;
  catB: string;
  w1: string; // versus, en rotation (famille classique)
  w2: string; // versus, en rotation (famille classique)
  wr: string; // rupture « duels »
  wf: string; // rupture « free »
  t: string[]; // t[1..4] : équipes de la catégorie A (t[0] inutilisé)
  teamB: string; // équipe de la catégorie B
  snapshot: PublishedSnapshot;
  /** Rencontres : `r<tour>w<atelier>` (ex. r1w1), `rup` (rupture, bloc 0). */
  m: Record<string, string>;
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

type SeedOpts = {
  /** Dates des deux jours (AAAA-MM-JJ). */
  day1?: string;
  day2?: string;
  settings?: Record<string, unknown>;
  status?: string;
  /** Pause de 5 min entre les tours 1 et 2 (jour 1). */
  pause?: boolean;
};

/**
 * Tournoi publié, même déroulé que tests/fixtures/ranking-snapshot.ts :
 * jour 1 : tours 1-3 de 10 min dès 09:00, puis rupture « Duels » de 20 min ;
 * jour 2 : tours 4-5 dès 09:00, puis rupture libre de 20 min (bloc 1).
 */
async function seed(opts: SeedOpts = {}): Promise<Seeded> {
  const day1 = opts.day1 ?? "2030-06-20";
  const day2 = opts.day2 ?? "2030-06-21";
  const settings = {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 3,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: false,
    },
    defaultDurationMinutes: 10,
    ruptures: 2,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points", "goal_difference"],
    ...opts.settings,
  };
  const slug = `r-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi résultats', 'rdv', $5, $6, $7, '{"mode":"final"}', 'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, day1, day2, JSON.stringify(settings)],
  );
  const cat = async (label: string) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label) values ($1, $2) returning id",
        [t.id, label],
      )
    ).id;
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
  const w1 = await ws(f.classicActivity, "Foot", '{"type":"versus"}', true);
  const w2 = await ws(f.classicActivity, "Basket", '{"type":"versus"}', true);
  const wr = await ws(f.ruptureActivity, "Duels", '{"type":"versus"}', false);
  const wf = await ws(f.ruptureActivity, "Libre", '{"type":"winners","winner":3,"other":0}', false);
  const team = async (categoryId: string, n: number) =>
    (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
        [t.id, categoryId, n, `Équipe ${n} ${crypto.randomUUID().slice(0, 6)}`],
      )
    ).id;
  const teams = [""];
  for (let i = 1; i <= 4; i++) teams.push(await team(catA, i));
  const teamB = await team(catB, 5);

  const pair = (a: number, b: number) => [
    { teamId: teams[a], position: 1 },
    { teamId: teams[b], position: 2 },
  ];
  const rot = (round: number, workshopId: string, a: number, b: number) => ({
    phase: "rotation" as const,
    round,
    workshopId,
    groupId: catA,
    teams: pair(a, b),
  });
  const draft: ScheduleDraft = {
    settings: { scenario: "split_two_days", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [
      { dayIndex: 1, date: day1, startTime: "09:00", targetEndTime: null, roundCount: 3, categoryIds: null },
      { dayIndex: 2, date: day2, startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null },
    ],
    breaks: [
      ...(opts.pause
        ? [{ dayIndex: 1, afterRound: 1, kind: "pause" as const, label: "Pause", minutes: 5, sortOrder: 0 }]
        : []),
      {
        dayIndex: 1,
        afterRound: 3,
        kind: "rupture",
        label: "Duels",
        minutes: 20,
        workshopId: wr,
        ruptureFormat: "duels",
        sortOrder: opts.pause ? 1 : 0,
      },
      {
        dayIndex: 2,
        afterRound: 5,
        kind: "rupture",
        label: "Libre",
        minutes: 20,
        workshopId: wf,
        ruptureFormat: "free",
        sortOrder: opts.pause ? 2 : 1,
      },
    ],
    matches: [
      rot(1, w1, 1, 2),
      rot(1, w2, 3, 4),
      rot(2, w1, 3, 1),
      rot(2, w2, 2, 4),
      rot(3, w1, 1, 4),
      rot(3, w2, 2, 3),
      rot(4, w1, 1, 2),
      rot(4, w2, 3, 4),
      rot(5, w1, 1, 3),
      rot(5, w2, 2, 4),
      { phase: "rupture", breakIndex: opts.pause ? 1 : 0, workshopId: wr, groupId: catA, teams: pair(1, 4) },
    ],
  };
  const tx = await beginAsUser(f.manager54);
  try {
    await tx.q("select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(draft)]);
    await tx.commit();
  } finally {
    await tx.rollback();
  }
  const wref = (id: string, label: string, inRotation: boolean, isRupture: boolean) => ({
    id,
    label,
    locationLabel: "Terrain 1",
    ruleType: "versus",
    durationMinutes: 10,
    inRotation,
    isRupture,
    ruptureFormat: "together" as const,
  });
  const snapshot = buildSnapshot(draft, {
    tournament: { id: t.id, name: "Tournoi résultats", slug, startsOn: day1, endsOn: day2 },
    teams: [
      ...teams
        .slice(1)
        .map((id, i) => ({ id, number: i + 1, name: `Équipe ${i + 1}`, categoryId: catA, groupId: catA, status: "confirmed" })),
      { id: teamB, number: 5, name: "Équipe 5", categoryId: catB, groupId: catB, status: "confirmed" },
    ],
    workshops: [
      wref(w1, "Foot", true, false),
      wref(w2, "Basket", true, false),
      wref(wr, "Duels", false, true),
      wref(wf, "Libre", false, true),
    ],
    categories: [
      { id: catA, label: "11-14 ans" },
      { id: catB, label: "15-17 ans" },
    ],
    groups: [],
    generatedAt: new Date().toISOString(),
  });
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [t.id, JSON.stringify(snapshot)]);
  const target = opts.status ?? "in_progress";
  for (const step of ["in_progress", "finished"]) {
    if (target === "registration_closed") break;
    await db.query("update tournaments set status = $2 where id = $1", [t.id, step]);
    if (step === target) break;
  }

  const rows = await db.query<{ id: string; phase: string; round: number | null; workshop_id: string }>(
    "select id, phase, round, workshop_id from matches where tournament_id = $1",
    [t.id],
  );
  const m: Record<string, string> = {};
  for (const r of rows) {
    if (r.phase === "rupture") m.rup = r.id;
    else m[`r${r.round}w${r.workshop_id === w1 ? 1 : 2}`] = r.id;
  }
  return { id: t.id, slug, catA, catB, w1, w2, wr, wf, t: teams, teamB, snapshot, m };
}

const hex64 = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

/** Accès staff actif (jeton + session anonyme), inséré directement (dates passées permises). */
async function staff(s: Seeded, role: string, workshopIds: string[] = [], name = "Samir"): Promise<string> {
  const u = await createUser({ anonymous: true });
  const tok = await one<{ id: string }>(
    `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at)
     values ($1, $2, 'Accès', $3, $4, now() + interval '1 day') returning id`,
    [s.id, hex64(), role, workshopIds],
  );
  await db.query("insert into staff_grants (token_id, user_id, display_name) values ($1, $2, $3)", [tok.id, u, name]);
  return u;
}

type Entry = {
  teamId: string;
  score?: number | null;
  success?: boolean | null;
  place?: number | null;
  winner?: boolean | null;
  forfeit?: boolean;
  card?: string | null;
  coachDuelWon?: boolean | null;
  points: number;
  outcome: string;
  goalsFor?: number | null;
  goalsAgainst?: number | null;
};

/** Duel a–b avec score : points 4 / 2 / 1 (barème par défaut). */
function duel(
  a: string,
  b: string,
  sa: number,
  sb: number,
  extra: { a?: Partial<Entry>; b?: Partial<Entry> } = {},
): Entry[] {
  const res = (x: number, y: number) => (x > y ? ["win", 4] : x === y ? ["draw", 2] : ["loss", 1]) as [string, number];
  const [oa, pa] = res(sa, sb);
  const [ob, pb] = res(sb, sa);
  return [
    {
      teamId: a,
      score: sa,
      points: pa,
      outcome: oa,
      goalsFor: sa,
      goalsAgainst: sb,
      forfeit: false,
      card: null,
      ...extra.a,
    },
    {
      teamId: b,
      score: sb,
      points: pb,
      outcome: ob,
      goalsFor: sb,
      goalsAgainst: sa,
      forfeit: false,
      card: null,
      ...extra.b,
    },
  ];
}

const SAVE = "select public.save_match_result($1, $2, $3, $4) v";

async function saveAs(
  userId: string | null,
  matchId: string,
  expected: number | null,
  teams: unknown,
  reason: string | null = null,
) {
  return (await callAs<{ v: number }>(userId, SAVE, [matchId, expected, JSON.stringify(teams), reason]))[0].v;
}

const corrections = async (matchId: string) =>
  db.query<{ author: string; reason: string | null; before: unknown; after: unknown }>(
    "select author, reason, before, after from result_corrections where match_id = $1 order by at, id",
    [matchId],
  );

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const c57 = (await one<{ id: string }>("select id from committees where code = '57'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
      programId,
    ])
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

describe("_result_deadline : même règle que editDeadline (tests/unit/deadlines.test.ts)", () => {
  const deadline = async (matchId: string) =>
    (await one<{ d: Date }>("select public._result_deadline($1) d", [matchId])).d.toISOString();

  it("rotation, dernier tour du jour, dernier tour du dernier jour, rupture", async () => {
    const s = await seed({ day1: "2026-06-20", day2: "2026-06-21" });
    const cases: [string, Parameters<typeof editDeadline>[1], string][] = [
      // Rotation : début du tour suivant du même jour.
      [s.m.r2w1, { phase: "rotation", round: 2, breakIndex: null, dayIndex: 1 }, "2026-06-20T09:20:00+02:00"],
      // Dernier tour du jour 1 : fin + 15 min (pas le tour 4 du lendemain).
      [s.m.r3w2, { phase: "rotation", round: 3, breakIndex: null, dayIndex: 1 }, "2026-06-20T09:45:00+02:00"],
      // Dernier tour du dernier jour : fin + 15 min.
      [s.m.r5w1, { phase: "rotation", round: 5, breakIndex: null, dayIndex: 2 }, "2026-06-21T09:35:00+02:00"],
      // Rupture : fin du bloc + 15 min.
      [s.m.rup, { phase: "rupture", round: null, breakIndex: 0, dayIndex: 1 }, "2026-06-20T10:05:00+02:00"],
    ];
    for (const [matchId, dm, expected] of cases) {
      expect(await deadline(matchId)).toBe(new Date(expected).toISOString());
      expect(new Date(editDeadline(s.snapshot, dm)).toISOString()).toBe(new Date(expected).toISOString());
    }
  });

  it("un bloc entre deux tours : début du tour suivant quand même", async () => {
    const s = await seed({ day1: "2026-06-20", day2: "2026-06-21", pause: true });
    // T1 09:00-09:10, pause 09:10-09:15, T2 09:15-09:25.
    expect(await deadline(s.m.r1w1)).toBe(new Date("2026-06-20T09:15:00+02:00").toISOString());
    expect(editDeadline(s.snapshot, { phase: "rotation", round: 1, breakIndex: null, dayIndex: 1 })).toBe(
      "2026-06-20T09:15:00+02:00",
    );
    // La rupture est le bloc 1 (après la pause) : 09:35 + 10 (T2 et T3 décalés de 5 min) → fin 09:55 + 15.
    expect(await deadline(s.m.rup)).toBe(
      new Date(editDeadline(s.snapshot, { phase: "rupture", round: null, breakIndex: 1, dayIndex: 1 })).toISOString(),
    );
    expect(await deadline(s.m.rup)).toBe(new Date("2026-06-20T10:10:00+02:00").toISOString());
  });
});

describe("save_match_result : droits", () => {
  it("scorer de l'atelier : version 1, rencontre verrouillée et jouée", async () => {
    const s = await seed();
    const scorer = await staff(s, "scorer", [s.w1]);
    expect(await saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 7, 5))).toBe(1);
    expect(await one("select result_locked, status from matches where id = $1", [s.m.r1w1])).toEqual({
      result_locked: true,
      status: "played",
    });
    expect(await one("select version, entered_by from match_results where match_id = $1", [s.m.r1w1])).toEqual({
      version: 1,
      entered_by: scorer,
    });
    const rows = await db.query(
      "select team_id, score, points, outcome, goals_for, goals_against, forfeit, card from match_result_teams where match_id = $1 order by points desc",
      [s.m.r1w1],
    );
    expect(rows).toEqual([
      {
        team_id: s.t[1],
        score: 7,
        points: 4,
        outcome: "win",
        goals_for: 7,
        goals_against: 5,
        forfeit: false,
        card: null,
      },
      {
        team_id: s.t[2],
        score: 5,
        points: 1,
        outcome: "loss",
        goals_for: 5,
        goals_against: 7,
        forfeit: false,
        card: null,
      },
    ]);
  });

  it("scorer d'un autre atelier, accueil, autre comité, anonyme : refusés", async () => {
    const s = await seed();
    const other = await seed();
    const scorer = await staff(s, "scorer", [s.w1]);
    await expectRaise(saveAs(scorer, s.m.r1w2, 0, duel(s.t[3], s.t[4], 1, 0)), "FORBIDDEN");
    await expectRaise(saveAs(await staff(s, "reception"), s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "FORBIDDEN");
    await expectRaise(saveAs(await staff(other, "scorekeeper"), s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "FORBIDDEN");
    await expectRaise(saveAs(f.manager57, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "FORBIDDEN");
    await expectDenied(saveAs(null, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)));
    await expectRaise(saveAs(f.manager54, crypto.randomUUID(), 0, duel(s.t[1], s.t[2], 1, 0)), "FORBIDDEN");
    expect(await db.query("select 1 from match_results where match_id in ($1, $2)", [s.m.r1w1, s.m.r1w2])).toEqual([]);
  });

  it("scoringBy = 'table' : scorer refusé ; table, staff complet, chargé acceptés", async () => {
    const s = await seed({ settings: { scoringBy: "table" } });
    await expectRaise(saveAs(await staff(s, "scorer", [s.w1]), s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "FORBIDDEN");
    expect(await saveAs(await staff(s, "scorekeeper"), s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0))).toBe(1);
    expect(await saveAs(await staff(s, "full"), s.m.r1w2, 0, duel(s.t[3], s.t[4], 1, 0))).toBe(1);
    expect(await saveAs(f.manager54, s.m.r2w1, 0, duel(s.t[3], s.t[1], 1, 0))).toBe(1);
  });

  it("réglage absent (ancien tournoi) : animateur·rices autorisé·es", async () => {
    const s = await seed();
    await db.query("update tournaments set settings = settings - 'scoringBy' where id = $1", [s.id]);
    expect(await saveAs(await staff(s, "scorer", [s.w2]), s.m.r1w2, 0, duel(s.t[3], s.t[4], 2, 2))).toBe(1);
  });

  it("scorer d'un atelier de rupture : saisit la rupture", async () => {
    const s = await seed();
    expect(await saveAs(await staff(s, "scorer", [s.wr]), s.m.rup, 0, duel(s.t[1], s.t[4], 3, 1))).toBe(1);
  });
});

describe("save_match_result : idempotence, versions, corrections", () => {
  it("double envoi identique : même version, aucune correction, un seul journal", async () => {
    const s = await seed();
    const scorer = await staff(s, "scorer", [s.w1]);
    expect(await saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 7, 5))).toBe(1);
    // Rejeu (réseau instable) : même contenu, version lue 0 ou 1, ordre des équipes inversé.
    expect(await saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 7, 5))).toBe(1);
    expect(await saveAs(scorer, s.m.r1w1, 1, duel(s.t[1], s.t[2], 7, 5).reverse())).toBe(1);
    expect(await corrections(s.m.r1w1)).toEqual([]);
    const audit = await db.query("select 1 from audit_log where action = 'result.saved' and entity_id = $1", [
      s.m.r1w1,
    ]);
    expect(audit).toHaveLength(1);
  });

  it("contenu différent sur la version 1 : version 2 et une correction (avant / après)", async () => {
    const s = await seed();
    const scorer = await staff(s, "scorer", [s.w1]);
    await saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 7, 5));
    expect(await saveAs(scorer, s.m.r1w1, 1, duel(s.t[1], s.t[2], 5, 7))).toBe(2);
    const c = await corrections(s.m.r1w1);
    expect(c).toHaveLength(1);
    expect(c[0].author).toBe(scorer);
    expect(c[0].reason).toBeNull();
    expect((c[0].before as { teamId: string; score: number }[]).find((x) => x.teamId === s.t[1])?.score).toBe(7);
    expect((c[0].after as { teamId: string; score: number }[]).find((x) => x.teamId === s.t[1])?.score).toBe(5);
    expect(await one("select version from match_results where match_id = $1", [s.m.r1w1])).toEqual({ version: 2 });
  });

  it("version lue dépassée : RESULT_VERSION_CONFLICT, rien n'est écrit", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 7, 5));
    await saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 6, 5));
    await expectRaise(saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 1, 5)), "RESULT_VERSION_CONFLICT");
    await expectRaise(saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 5)), "RESULT_VERSION_CONFLICT");
    await expectRaise(saveAs(table, s.m.r1w1, null, duel(s.t[1], s.t[2], 1, 5)), "RESULT_VERSION_CONFLICT");
    // Première saisie annoncée comme correction.
    await expectRaise(saveAs(table, s.m.r1w2, 1, duel(s.t[3], s.t[4], 1, 5)), "RESULT_VERSION_CONFLICT");
    expect(await one("select version from match_results where match_id = $1", [s.m.r1w1])).toEqual({ version: 2 });
    expect(await corrections(s.m.r1w1)).toHaveLength(1);
  });

  it("deux premières saisies simultanées : la seconde est refusée", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const a = await beginAsUser(table);
    const b = await beginAsUser(table);
    try {
      await a.q(SAVE, [s.m.r1w1, 0, JSON.stringify(duel(s.t[1], s.t[2], 7, 5)), null]);
      const pending = b.q(SAVE, [s.m.r1w1, 0, JSON.stringify(duel(s.t[1], s.t[2], 1, 5)), null]);
      await waitForLockWait();
      await a.commit();
      await expectRaise(pending, "RESULT_VERSION_CONFLICT");
    } finally {
      await a.rollback();
      await b.rollback();
    }
  });

  it("équipes différentes de la rencontre : RESULT_TEAMS_MISMATCH ; saisie mal formée : RESULT_INVALID", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const d = duel(s.t[1], s.t[2], 1, 0);
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0]]), "RESULT_TEAMS_MISMATCH");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], teamId: s.t[3] }]), "RESULT_TEAMS_MISMATCH");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], d[1], { ...d[1], teamId: s.t[3] }]), "RESULT_TEAMS_MISMATCH");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], d[0]]), "RESULT_TEAMS_MISMATCH");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], points: -1 }]), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], outcome: "x" }]), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], score: "abc" }]), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], card: "joker" }]), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], { ...d[1], coachDuelWon: true }]), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, { teams: d }), "RESULT_INVALID");
    await expectRaise(saveAs(table, s.m.r1w1, 0, [d[0], 3]), "RESULT_INVALID");
    expect(await db.query("select 1 from match_results where match_id = $1", [s.m.r1w1])).toEqual([]);
    expect(await one("select result_locked from matches where id = $1", [s.m.r1w1])).toEqual({ result_locked: false });
  });

  it("forfait : statut forfeit de la rencontre", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 0, { b: { forfeit: true, points: 0 } }));
    expect(await one("select status from matches where id = $1", [s.m.r1w1])).toEqual({ status: "forfeit" });
  });
});

describe("save_match_result : délai de correction", () => {
  it("délai passé : scorer refusé ; première saisie libre pour la table ; correction avec motif, tracée", async () => {
    const s = await seed({ day1: "2020-06-20", day2: "2020-06-21" });
    const scorer = await staff(s, "scorer", [s.w1]);
    const table = await staff(s, "scorekeeper");
    await expectRaise(saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "RESULT_DEADLINE_PASSED");
    // Feuille recopiée en retard : première saisie sans motif, pas une correction.
    expect(await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0))).toBe(1);
    expect(await corrections(s.m.r1w1)).toEqual([]);
    expect(await saveAs(f.manager54, s.m.r1w2, 0, duel(s.t[3], s.t[4], 1, 0))).toBe(1);
    // Correction après le délai (table ou chargé) : motif obligatoire.
    await expectRaise(saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 0, 1)), "REASON_REQUIRED");
    await expectRaise(saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 0, 1), "   "), "REASON_REQUIRED");
    await expectRaise(saveAs(f.manager54, s.m.r1w1, 1, duel(s.t[1], s.t[2], 0, 1)), "REASON_REQUIRED");
    expect(await saveAs(f.manager54, s.m.r1w1, 1, duel(s.t[1], s.t[2], 0, 1), "Erreur de saisie")).toBe(2);
    const c = await corrections(s.m.r1w1);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ author: f.manager54, reason: "Erreur de saisie" });
    expect(c[0].before).not.toBeNull();
    // Le scorer ne corrige plus, même à l'identique d'une autre valeur.
    await expectRaise(saveAs(scorer, s.m.r1w1, 2, duel(s.t[1], s.t[2], 5, 1)), "RESULT_DEADLINE_PASSED");
    // Rejeu identique : sans effet, même après le délai.
    expect(await saveAs(scorer, s.m.r1w1, 2, duel(s.t[1], s.t[2], 0, 1))).toBe(2);
    await expectRaise(saveAs(table, s.m.r1w1, 2, duel(s.t[1], s.t[2], 5, 1), "x".repeat(501)), "INVALID_REASON");
  });

  it("dans le délai : correction libre du scorer (sans motif)", async () => {
    const s = await seed();
    const scorer = await staff(s, "scorer", [s.w1]);
    await saveAs(scorer, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0));
    expect(await saveAs(scorer, s.m.r1w1, 1, duel(s.t[1], s.t[2], 2, 0))).toBe(2);
  });
});

describe("save_match_result : saisie fermée", () => {
  it("tournoi non en cours : RESULTS_CLOSED", async () => {
    for (const status of ["registration_closed", "finished"]) {
      const s = await seed({ status });
      await expectRaise(saveAs(f.manager54, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "RESULTS_CLOSED");
    }
  });

  it("planning modifié non republié, ou dépublié : RESULTS_CLOSED", async () => {
    const s = await seed();
    await db.query("update schedules set status = 'draft', revision = revision + 1 where tournament_id = $1", [s.id]);
    await expectRaise(saveAs(f.manager54, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0)), "RESULTS_CLOSED");
    const u = await seed();
    await callAs(f.manager54, "select public.unpublish_schedule($1)", [u.id]);
    await expectRaise(saveAs(f.manager54, u.m.r1w1, 0, duel(u.t[1], u.t[2], 1, 0)), "RESULTS_CLOSED");
  });

  it("save_schedule refusé après une saisie", async () => {
    const s = await seed();
    await saveAs(f.manager54, s.m.r1w1, 0, duel(s.t[1], s.t[2], 1, 0));
    const rev = (await one<{ revision: number }>("select revision from schedules where tournament_id = $1", [s.id]))
      .revision;
    await expectRaise(
      callAs(f.manager54, "select public.save_schedule($1, $2, $3)", [
        s.id,
        rev,
        JSON.stringify({
          settings: { scenario: "single_day" },
          roundMinutes: 10,
          days: [
            {
              dayIndex: 1,
              date: "2030-06-20",
              startTime: "09:00",
              targetEndTime: null,
              roundCount: 1,
              categoryIds: null,
            },
          ],
        }),
      ]),
      "SCHEDULE_RESULTS_LOCKED",
    );
  });
});

describe("cartes coachs", () => {
  it("Double point deux fois pour la même équipe : COACH_CARD_USED ; autre carte permise ; correction gardant la carte permise", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 1, { a: { card: "double_point", points: 8 } }));
    await expectRaise(
      saveAs(table, s.m.r2w1, 0, duel(s.t[3], s.t[1], 0, 2, { b: { card: "double_point", points: 8 } })),
      "COACH_CARD_USED",
    );
    expect(await db.query("select 1 from match_results where match_id = $1", [s.m.r2w1])).toEqual([]);
    expect(
      await saveAs(table, s.m.r2w1, 0, duel(s.t[3], s.t[1], 0, 2, { b: { card: "coach_duel", coachDuelWon: true } })),
    ).toBe(1);
    // Correction de la première rencontre, carte conservée.
    expect(
      await saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 4, 1, { a: { card: "double_point", points: 8 } })),
    ).toBe(2);
    // Annuler la carte (correction) la rend de nouveau jouable ailleurs.
    expect(await saveAs(table, s.m.r1w1, 2, duel(s.t[1], s.t[2], 4, 1))).toBe(3);
    expect(
      await saveAs(table, s.m.r3w1, 0, duel(s.t[1], s.t[4], 2, 1, { a: { card: "double_point", points: 8 } })),
    ).toBe(1);
  });

  it("deux saisies quasi simultanées de la même carte : la seconde est refusée", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const a = await beginAsUser(table);
    const b = await beginAsUser(table);
    try {
      await a.q(SAVE, [s.m.r1w1, 0, JSON.stringify(duel(s.t[1], s.t[2], 3, 1, { a: { card: "cheh" } })), null]);
      const pending = b.q(SAVE, [
        s.m.r2w1,
        0,
        JSON.stringify(duel(s.t[3], s.t[1], 3, 1, { b: { card: "cheh" } })),
        null,
      ]);
      await waitForLockWait();
      await a.commit();
      await expectRaise(pending, "COACH_CARD_USED");
    } finally {
      await a.rollback();
      await b.rollback();
    }
  });

  it("cartes désactivées : carte refusée", async () => {
    const s = await seed({ settings: { coachCards: false } });
    await expectRaise(
      saveAs(f.manager54, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 1, { a: { card: "cheh" } })),
      "RESULT_INVALID",
    );
  });
});

describe("forfaits", () => {
  // Jour 1 passé (tours 1 à 3, rupture), jour 2 à venir (tours 4 et 5).
  const mixed = () => seed({ day1: "2020-06-20", day2: "2030-06-21" });

  it("declare_day_forfeit : rencontres à venir non saisies marquées, passées ou saisies intactes", async () => {
    const s = await mixed();
    const table = await staff(s, "scorekeeper");
    await saveAs(table, s.m.r4w1, 0, duel(s.t[1], s.t[2], 1, 0));
    const ids = (await callAs<{ ids: string[] }>(table, "select public.declare_day_forfeit($1) ids", [s.t[1]]))[0].ids;
    expect(ids).toEqual([s.m.r5w1]);
    expect(await db.query("select match_id, team_id from match_forfeits where team_id = $1", [s.t[1]])).toEqual([
      { match_id: s.m.r5w1, team_id: s.t[1] },
    ]);
    const team = await one<{ status: string; forfeit_at: Date | null }>(
      "select status, forfeit_at from teams where id = $1",
      [s.t[1]],
    );
    expect(team.status).toBe("forfeit");
    expect(team.forfeit_at!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    // Idempotent.
    expect(
      (await callAs<{ ids: string[] }>(table, "select public.declare_day_forfeit($1) ids", [s.t[1]]))[0].ids,
    ).toEqual([s.m.r5w1]);
    expect(await db.query("select 1 from match_forfeits where team_id = $1", [s.t[1]])).toHaveLength(1);
    // Journal : une seule ligne (le rejeu ne marque rien de nouveau).
    const audit = await db.query<{ details: { match_ids: string[] } }>(
      "select details from audit_log where action = 'team.day_forfeit' and entity_id = $1",
      [s.t[1]],
    );
    expect(audit.map((a) => a.details.match_ids)).toEqual([[s.m.r5w1]]);
    // Résultats intacts.
    expect(await one("select version from match_results where match_id = $1", [s.m.r4w1])).toEqual({ version: 1 });
  });

  it("double forfait déclaré en deux fois : duel à venir réglé par le premier forfait renvoyé pour être réenregistré", async () => {
    const s = await mixed();
    const table = await staff(s, "scorekeeper");
    // r4w1 (à venir) : t1–t2. t1 déclarée forfait, duel réglé (t2 vainqueur 3–0).
    await callAs(table, "select public.declare_day_forfeit($1)", [s.t[1]]);
    const won = duel(s.t[1], s.t[2], 0, 3, {
      a: { forfeit: true, points: 0, score: null },
      b: { score: null },
    });
    expect(await saveAs(table, s.m.r4w1, 0, won)).toBe(1);
    // Saisi par un premier forfait mais où t2 joue réellement (passé) : jamais renvoyé.
    await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 0, 3, { a: { forfeit: true, points: 0, score: null } }));
    // t2 forfait à son tour : r4w1 renvoyé (avec ses autres rencontres à venir), pas marqué d'avance.
    const ids = (await callAs<{ ids: string[] }>(table, "select public.declare_day_forfeit($1) ids", [s.t[2]]))[0].ids;
    expect(ids).toEqual([s.m.r4w1, s.m.r5w2]);
    expect(await db.query("select match_id from match_forfeits where team_id = $1", [s.t[2]])).toEqual([
      { match_id: s.m.r5w2 },
    ]);
    // Réenregistré en double forfait sur la version lue, sans motif (rencontre pas commencée).
    const both = [
      { teamId: s.t[1], forfeit: true, points: 0, outcome: "loss" },
      { teamId: s.t[2], forfeit: true, points: 0, outcome: "loss" },
    ];
    expect(await saveAs(table, s.m.r4w1, 1, both)).toBe(2);
    expect(await corrections(s.m.r4w1)).toMatchObject([{ reason: null }]);
    // Plus rien à régler : seule la rencontre non saisie reste renvoyée.
    expect(
      (await callAs<{ ids: string[] }>(f.manager54, "select public.mark_forfeit($1) ids", [s.t[2]]))[0].ids,
    ).toEqual([s.m.r5w2]);
  });

  it("declare_day_forfeit : accueil, scorer et anonyme refusés", async () => {
    const s = await mixed();
    await expectRaise(
      callAs(await staff(s, "reception"), "select public.declare_day_forfeit($1)", [s.t[1]]),
      "FORBIDDEN",
    );
    await expectRaise(
      callAs(await staff(s, "scorer", [s.w1]), "select public.declare_day_forfeit($1)", [s.t[1]]),
      "FORBIDDEN",
    );
    await expectDenied(callAs(null, "select public.declare_day_forfeit($1)", [s.t[1]]));
    expect(await one("select status from teams where id = $1", [s.t[1]])).toEqual({ status: "confirmed" });
  });

  it("mark_forfeit (accueil) : même effet ; forfeit_at effacé si l'équipe revient", async () => {
    const s = await mixed();
    const reception = await staff(s, "reception");
    await callAs(reception, "select public.mark_forfeit($1)", [s.t[2]]);
    const rows = await db.query<{ match_id: string }>(
      "select match_id from match_forfeits where team_id = $1 order by match_id",
      [s.t[2]],
    );
    expect(rows.map((r) => r.match_id).sort()).toEqual([s.m.r4w1, s.m.r5w2].sort());
    const team = await one<{ status: string; forfeit_at: Date | null }>(
      "select status, forfeit_at from teams where id = $1",
      [s.t[2]],
    );
    expect(team.status).toBe("forfeit");
    expect(team.forfeit_at).not.toBeNull();
    // Un résultat saisi efface le forfait déclaré de la rencontre.
    await saveAs(f.manager54, s.m.r4w1, 0, duel(s.t[1], s.t[2], 3, 0, { b: { forfeit: true, points: 0 } }));
    expect(await db.query("select match_id from match_forfeits where team_id = $1", [s.t[2]])).toEqual([
      { match_id: s.m.r5w2 },
    ]);
    await callAs(f.manager54, "select public.set_team_status($1, 'present')", [s.t[2]]);
    expect(await one("select forfeit_at from teams where id = $1", [s.t[2]])).toEqual({ forfeit_at: null });
    expect(await db.query("select 1 from match_forfeits where team_id = $1", [s.t[2]])).toEqual([]);
  });
});

describe("rencontres libres, 11 Story, tirage au sort", () => {
  it("create_free_match : table sur un bloc libre ; saisie ensuite", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const brk = async (workshopId: string) =>
      (
        await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1 and workshop_id = $2", [
          s.id,
          workshopId,
        ])
      ).id;
    const free = await brk(s.wf);
    const duels = await brk(s.wr);
    const CREATE = "select public.create_free_match($1, $2, $3, $4) id";
    const id = (await callAs<{ id: string }>(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2], s.t[3]]]))[0].id;
    expect(
      await one("select phase, round, break_id, workshop_id, category_id, status from matches where id = $1", [id]),
    ).toEqual({
      phase: "rupture",
      round: null,
      break_id: free,
      workshop_id: s.wf,
      category_id: s.catA,
      status: "planned",
    });
    expect(
      await db.query("select team_id, position from match_teams where match_id = $1 order by position", [id]),
    ).toEqual([
      { team_id: s.t[1], position: 1 },
      { team_id: s.t[2], position: 2 },
      { team_id: s.t[3], position: 3 },
    ]);
    await expectRaise(callAs(table, CREATE, [s.id, duels, s.wr, [s.t[1], s.t[2]]]), "FREE_MATCH_INVALID");
    await expectRaise(callAs(table, CREATE, [s.id, free, s.wr, [s.t[1], s.t[2]]]), "FREE_MATCH_INVALID");
    await expectRaise(callAs(table, CREATE, [s.id, free, s.wf, [s.t[1], s.teamB]]), "FREE_MATCH_INVALID");
    await expectRaise(callAs(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[1]]]), "FREE_MATCH_INVALID");
    await expectRaise(callAs(table, CREATE, [s.id, free, s.wf, []]), "FREE_MATCH_INVALID");
    await expectRaise(
      callAs(await staff(s, "scorer", [s.wf]), CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]]]),
      "FORBIDDEN",
    );
    const entries = [
      { teamId: s.t[1], winner: true, points: 3, outcome: "win" },
      { teamId: s.t[2], winner: false, points: 0, outcome: "none" },
      { teamId: s.t[3], winner: false, points: 0, outcome: "none" },
    ];
    expect(await saveAs(table, id, 0, entries)).toBe(1);
    const pub = (
      await callAs<{ r: { results: { matchId: string; breakIndex: number | null; phase: string }[] } }>(
        null,
        "select public.public_results($1) r",
        [s.slug],
      )
    )[0].r;
    expect(pub.results.find((r) => r.matchId === id)).toMatchObject({ phase: "rupture", breakIndex: 1 });
  });

  it("create_free_match : un nouvel essai avec le même identifiant de demande ne crée rien de plus", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const free = (
      await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1 and workshop_id = $2", [
        s.id,
        s.wf,
      ])
    ).id;
    const CREATE = "select public.create_free_match($1, $2, $3, $4, $5) id";
    const request = "6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f";
    const first = (await callAs<{ id: string }>(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], request]))[0].id;
    const again = (await callAs<{ id: string }>(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], request]))[0].id;
    expect(again).toBe(first);
    const count = async () =>
      Number(
        (await one<{ n: string }>("select count(*) n from matches where tournament_id = $1 and break_id = $2", [s.id, free]))
          .n,
      );
    expect(await count()).toBe(1);
    expect(
      await db.query("select team_id from match_teams where match_id = $1 order by position", [first]),
    ).toEqual([{ team_id: s.t[1] }, { team_id: s.t[2] }]);
    // Autre identifiant, ou aucun : une nouvelle rencontre à chaque fois.
    await callAs(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], "0d9e8f7a-6b5c-4d3e-8f1a-2b3c4d5e6f70"]);
    await callAs(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], null]);
    await callAs(table, CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], null]);
    expect(await count()).toBe(4);
    // Le même identifiant dans un autre tournoi n'est pas un rejeu.
    const other = await seed();
    const otherTable = await staff(other, "scorekeeper");
    const otherFree = (
      await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1 and workshop_id = $2", [
        other.id,
        other.wf,
      ])
    ).id;
    const elsewhere = (
      await callAs<{ id: string }>(otherTable, CREATE, [other.id, otherFree, other.wf, [other.t[1], other.t[2]], request])
    )[0].id;
    expect(elsewhere).not.toBe(first);
    // Rejeu sans les droits : refusé avant toute lecture.
    await expectRaise(
      callAs(await staff(s, "scorer", [s.wf]), CREATE, [s.id, free, s.wf, [s.t[1], s.t[2]], request]),
      "FORBIDDEN",
    );
  });

  it("save_story_result et set_tie_draw : table seulement", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const STORY = "select public.save_story_result($1, $2, $3, $4)";
    await callAs(table, STORY, [s.id, s.t[1], true, 3]);
    await callAs(table, STORY, [s.id, s.t[1], false, 0]);
    expect(await db.query("select fulfilled, points from story_results where team_id = $1", [s.t[1]])).toEqual([
      { fulfilled: false, points: 0 },
    ]);
    await expectRaise(callAs(table, STORY, [s.id, s.t[1], true, -1]), "RESULT_INVALID");
    await expectRaise(callAs(await staff(s, "scorer", [s.w1]), STORY, [s.id, s.t[1], true, 3]), "FORBIDDEN");
    const other = await seed();
    await expectRaise(callAs(table, STORY, [s.id, other.t[1], true, 3]), "INVALID_TEAM");
    // Défi 11 Story désactivé : refusé.
    const off = await seed({ settings: { storyChallenge: false } });
    await expectRaise(callAs(await staff(off, "scorekeeper"), STORY, [off.id, off.t[1], true, 3]), "STORY_DISABLED");
    expect(await db.query("select 1 from story_results where tournament_id = $1", [off.id])).toEqual([]);

    const DRAW = "select public.set_tie_draw($1, $2, $3)";
    await callAs(table, DRAW, [s.id, s.catA, [s.t[2], s.t[1]]]);
    expect(
      await one("select team_ids from tie_draws where tournament_id = $1 and category_id = $2", [s.id, s.catA]),
    ).toEqual({
      team_ids: [s.t[2], s.t[1]],
    });
    await expectRaise(callAs(table, DRAW, [s.id, s.catA, [s.t[1], s.teamB]]), "INVALID_TEAM");
    await expectRaise(callAs(table, DRAW, [s.id, s.catA, [s.t[1], s.t[1]]]), "INVALID_TEAM");
    await expectRaise(callAs(await staff(s, "reception"), DRAW, [s.id, s.catA, [s.t[1]]]), "FORBIDDEN");
    await callAs(table, DRAW, [s.id, s.catA, []]);
    expect(await db.query("select 1 from tie_draws where tournament_id = $1", [s.id])).toEqual([]);
    // Tournoi terminé : le tirage reste possible (égalités finales), pas la saisie.
    await db.query("update tournaments set status = 'finished' where id = $1", [s.id]);
    await callAs(table, DRAW, [s.id, s.catA, [s.t[1], s.t[2]]]);
    expect(await db.query("select 1 from tie_draws where tournament_id = $1", [s.id])).toHaveLength(1);
    await expectRaise(callAs(table, STORY, [s.id, s.t[1], true, 3]), "RESULTS_CLOSED");
    // Archivé : fermé ; les accès staff sont révoqués à l'archivage (module 6c).
    await db.query("update tournaments set status = 'archived' where id = $1", [s.id]);
    await expectRaise(callAs(table, DRAW, [s.id, s.catA, [s.t[1]]]), "FORBIDDEN");
  });
});

describe("lecture des résultats", () => {
  type Pub = Record<string, unknown> & {
    results: Record<string, unknown>[];
    teamStatus: Record<string, string>;
    forfeitSince: Record<string, string>;
    draws: Record<string, string[]>;
    forfeits: { matchId: string; teamId: string }[];
    classicWorkshopIds: string[];
    tieBreakers: string[];
    story: { teamId: string; points: number }[];
  };

  async function filled() {
    const s = await seed({ day1: "2020-06-20", day2: "2030-06-21" });
    const table = await staff(s, "scorekeeper", [], "Léa");
    await saveAs(
      table,
      s.m.r1w1,
      0,
      duel(s.t[1], s.t[2], 7, 5, { a: { card: "coach_duel", coachDuelWon: true } }),
      "Motif secret",
    );
    await saveAs(
      table,
      s.m.r1w1,
      1,
      duel(s.t[1], s.t[2], 6, 5, { a: { card: "coach_duel", coachDuelWon: true } }),
      "Autre motif secret",
    );
    await saveAs(table, s.m.rup, 0, duel(s.t[1], s.t[4], 2, 0), "Motif rupture");
    await callAs(table, "select public.save_story_result($1, $2, true, 3)", [s.id, s.t[3]]);
    await callAs(table, "select public.set_tie_draw($1, $2, $3)", [s.id, s.catA, [s.t[2], s.t[1]]]);
    await callAs(table, "select public.declare_day_forfeit($1)", [s.t[4]]);
    return { s, table };
  }

  it("public_results : anonyme, clés exactes, sans auteur ni motif", async () => {
    const { s } = await filled();
    const r = (await callAs<{ r: Pub }>(null, "select public.public_results($1) r", [s.slug]))[0].r;
    expect(Object.keys(r).sort()).toEqual(
      [
        "bonus", // module 5 (20261223001200_finals.sql)
        "classicWorkshopIds",
        "draws",
        "forfeitSince",
        "forfeits",
        "results",
        "story",
        "teamStatus",
        "tieBreakers",
      ].sort(),
    );
    expect(r.results).toHaveLength(2);
    const rot = r.results.find((x) => x.matchId === s.m.r1w1)!;
    expect(Object.keys(rot).sort()).toEqual(
      ["breakIndex", "categoryId", "groupId", "matchId", "phase", "round", "teams", "updatedAt", "workshopId"].sort(),
    );
    expect(rot).toMatchObject({ phase: "rotation", round: 1, breakIndex: null, workshopId: s.w1, categoryId: s.catA });
    expect(rot.teams).toEqual([
      {
        teamId: s.t[1],
        score: 6,
        points: 4,
        outcome: "win",
        goalsFor: 6,
        goalsAgainst: 5,
        forfeit: false,
        card: "coach_duel",
      },
      {
        teamId: s.t[2],
        score: 5,
        points: 1,
        outcome: "loss",
        goalsFor: 5,
        goalsAgainst: 6,
        forfeit: false,
        card: null,
      },
    ]);
    expect(r.results.find((x) => x.matchId === s.m.rup)).toMatchObject({
      phase: "rupture",
      round: null,
      breakIndex: 0,
      workshopId: s.wr,
    });
    expect(r.story).toEqual([{ teamId: s.t[3], points: 3 }]);
    expect(r.teamStatus).toEqual({
      [s.t[1]]: "confirmed",
      [s.t[2]]: "confirmed",
      [s.t[3]]: "confirmed",
      [s.t[4]]: "forfeit",
      [s.teamB]: "confirmed",
    });
    expect(Object.keys(r.forfeitSince)).toEqual([s.t[4]]);
    expect(r.draws).toEqual({ [s.catA]: [s.t[2], s.t[1]] });
    expect(r.forfeits.sort((a, b) => a.matchId.localeCompare(b.matchId))).toEqual(
      [
        { matchId: s.m.r4w2, teamId: s.t[4] },
        { matchId: s.m.r5w2, teamId: s.t[4] },
      ].sort((a, b) => a.matchId.localeCompare(b.matchId)),
    );
    expect(r.classicWorkshopIds.sort()).toEqual([s.w1, s.w2].sort());
    expect(r.tieBreakers).toEqual(["points", "goal_difference"]);
    const text = JSON.stringify(r);
    for (const forbidden of [
      "reason",
      "author",
      "entered_by",
      "enteredBy",
      "coachDuelWon",
      "Motif",
      "Léa",
      "version",
      "Sam Durand",
      "sam@example.org",
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("public_results : null pour un tournoi brouillon, un planning non publié, un slug inconnu", async () => {
    const { s } = await filled();
    // Retour au brouillon impossible par les transitions permises : déclencheurs court-circuités.
    await db.query(
      `begin; set local session_replication_role = replica; update tournaments set status = 'draft' where id = '${s.id}'; commit;`,
    );
    expect(await callAs(null, "select public.public_results($1) r", [s.slug])).toEqual([{ r: null }]);
    const u = await seed();
    await callAs(f.manager54, "select public.unpublish_schedule($1)", [u.id]);
    expect(await callAs(null, "select public.public_results($1) r", [u.slug])).toEqual([{ r: null }]);
    expect(await callAs(null, "select public.public_results('inconnu-xyz') r", [])).toEqual([{ r: null }]);
  });

  it("staff_results : staff du tournoi (réception comprise) ; autre tournoi et anonyme refusés", async () => {
    const { s } = await filled();
    const SR = "select public.staff_results($1) r";
    type Staff = Omit<Pub, "results"> & {
      results: (Record<string, unknown> & {
        version: number;
        enteredBy: string | null;
        teams: Record<string, unknown>[];
      })[];
      corrections: {
        matchId: string;
        reason: string | null;
        author: string | null;
        before: unknown;
        after: unknown;
        at: string;
      }[];
      cardsLeft: Record<string, string[]>;
      matches: { matchId: string; teamIds: string[] }[];
      breaks: { breakId: string; breakIndex: number }[];
    };
    const r = (await callAs<{ r: Staff }>(await staff(s, "reception"), SR, [s.id]))[0].r;
    // Identifiants des blocs dans l'ordre de l'instantané (create_free_match).
    const brkRows = await db.query<{ id: string }>(
      "select id from schedule_breaks where tournament_id = $1 order by day_index, after_round, sort_order, id",
      [s.id],
    );
    expect(r.breaks).toEqual(brkRows.map((b, i) => ({ breakId: b.id, breakIndex: i })));
    const rot = r.results.find((x) => x.matchId === s.m.r1w1)!;
    expect(rot.version).toBe(2);
    expect(rot.enteredBy).toBe("Léa");
    expect(rot.teams[0]).toMatchObject({ teamId: s.t[1], coachDuelWon: true, card: "coach_duel", score: 6 });
    const c = r.corrections.filter((x) => x.matchId === s.m.r1w1);
    expect(c.map((x) => x.reason)).toEqual(["Autre motif secret"]);
    expect(c.every((x) => x.author === "Léa")).toBe(true);
    expect(r.cardsLeft[s.t[1]].sort()).toEqual(["cheh", "double_point"]);
    expect(r.cardsLeft[s.t[2]].sort()).toEqual(["cheh", "coach_duel", "double_point"]);
    // Toutes les rencontres, saisies ou non (la saisie relie l'instantané aux identifiants).
    expect(r.matches.map((x) => x.matchId).sort()).toEqual(Object.values(s.m).sort());
    expect(r.matches.find((x) => x.matchId === s.m.r1w1)).toEqual({
      matchId: s.m.r1w1,
      phase: "rotation",
      round: 1,
      breakIndex: null,
      workshopId: s.w1,
      groupId: s.catA,
      categoryId: s.catA,
      teamIds: [s.t[1], s.t[2]],
    });
    expect(r.matches.find((x) => x.matchId === s.m.rup)).toMatchObject({
      phase: "rupture",
      round: null,
      breakIndex: 0,
      workshopId: s.wr,
      teamIds: [s.t[1], s.t[4]],
    });
    expect((await callAs<{ r: Staff }>(await staff(s, "scorer", [s.w1]), SR, [s.id]))[0].r.results).toHaveLength(2);
    expect((await callAs<{ r: Staff }>(f.manager54, SR, [s.id]))[0].r.results).toHaveLength(2);
    const other = await seed();
    await expectRaise(callAs(await staff(other, "scorekeeper"), SR, [s.id]), "FORBIDDEN");
    await expectRaise(callAs(f.manager57, SR, [s.id]), "FORBIDDEN");
    await expectDenied(callAs(null, SR, [s.id]));
  });

  it("tables : aucune lecture directe pour le staff ni l'anonyme ; chargé seulement", async () => {
    const { s, table } = await filled();
    for (const tbl of ["match_results", "match_result_teams", "result_corrections", "match_forfeits"]) {
      expect(await callAs(table, `select * from ${tbl}`)).toEqual([]);
      await expectDenied(callAs(null, `select * from ${tbl}`));
    }
    expect(
      await callAs(f.manager54, "select match_id from match_results where match_id = $1", [s.m.r1w1]),
    ).toHaveLength(1);
    expect(await callAs(f.manager57, "select match_id from match_results where match_id = $1", [s.m.r1w1])).toEqual([]);
    expect(
      await callAs(f.manager54, "select team_id from story_results where tournament_id = $1", [s.id]),
    ).toHaveLength(1);
    await expectDenied(callAs(f.manager54, "delete from match_results where match_id = $1", [s.m.r1w1]));
  });

  it("journal : result.saved avec identifiants, sans motif ni nom", async () => {
    const { s } = await filled();
    const rows = await db.query<{ details: Record<string, unknown> }>(
      "select details from audit_log where action = 'result.saved' and entity_id = $1 order by id",
      [s.m.r1w1],
    );
    expect(rows).toHaveLength(2);
    expect(rows[1].details).toMatchObject({ tournament_id: s.id, match_id: s.m.r1w1, version: 2, correction: true });
    const text = JSON.stringify(rows);
    expect(text).not.toContain("Motif");
    expect(text).not.toContain("Léa");
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildBracket, type BracketOptions } from "@/domain/finals/bracket";
import { decideWinner } from "@/domain/finals/score";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft } from "@/domain/schedule/types";
import {
  beginAsUser,
  createUser,
  db,
  expectDenied,
  expectRaise,
  waitForLockWait,
} from "./harness";

// Module 5 : phase finale (qualification, saisie par périodes, corrections, verrou du
// classement préliminaire, lecture publique) — migration 20261223001200_finals.sql.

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
  w1: string; // rencontres de la catégorie A
  w2: string; // rencontres de la catégorie B
  wf: string; // rupture libre
  breakId: string;
  a: string[]; // équipes de A, a[0] = mieux classée dans les appels
  b: string[];
  m: { a1: string; b1: string };
};

let f: Fixtures;

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params))[0];
}

async function callAs<T>(
  userId: string | null,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const tx = await beginAsUser(userId);
  try {
    const rows = await tx.q<T>(sql, params);
    await tx.commit();
    return rows;
  } finally {
    await tx.rollback();
  }
}

type FinalsCfg = {
  format: FinalsFormat;
  qualifiers?: number | null;
  seeding?: "ranking" | "draw";
  thirdPlace?: boolean;
  placementMatches?: boolean;
  tieBreak?: "sudden_death" | "extra_time" | "preliminary_rank";
};

/** Tournoi en cours, planning publié : catégorie A (nA équipes), catégorie B (2 équipes). */
async function seed(
  opts: { nA?: number; finals?: FinalsCfg } = {},
): Promise<Seeded> {
  const nA = opts.nA ?? 4;
  const day = "2030-06-20";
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
    ruptures: 1,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const finals = {
    qualifiers: null,
    seeding: "ranking",
    thirdPlace: false,
    placementMatches: false,
    tieBreak: "sudden_death",
    ...(opts.finals ?? { format: "semis" }),
  };
  const slug = `f-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi finale', 'rdv', $5, $5, $6, $7, 'registration_closed')
     returning id`,
    [
      f.c54,
      f.programId,
      f.seasonId,
      slug,
      day,
      JSON.stringify(settings),
      JSON.stringify(finals),
    ],
  );
  const cat = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        "insert into tournament_categories (tournament_id, label, sort_order) values ($1, $2, $3) returning id",
        [t.id, label, order],
      )
    ).id;
  const catA = await cat("11-14 ans", 0);
  const catB = await cat("15-17 ans", 1);
  const ws = async (
    activity: string,
    label: string,
    rule: string,
    inRotation: boolean,
  ) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation)
         values ($1, $2, $3, 'Terrain 1', $4, 10, $5) returning id`,
        [t.id, activity, label, rule, inRotation],
      )
    ).id;
  const w1 = await ws(f.classicActivity, "Foot", '{"type":"versus"}', true);
  const w2 = await ws(f.classicActivity, "Basket", '{"type":"versus"}', true);
  const wf = await ws(
    f.ruptureActivity,
    "Libre",
    '{"type":"winners","winner":3,"other":0}',
    false,
  );
  let number = 0;
  const team = async (categoryId: string) =>
    (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
        [
          t.id,
          categoryId,
          ++number,
          `Équipe ${number} ${crypto.randomUUID().slice(0, 6)}`,
        ],
      )
    ).id;
  const a: string[] = [];
  for (let i = 0; i < nA; i++) a.push(await team(catA));
  const b = [await team(catB), await team(catB)];
  const pair = (x: string, y: string) => [
    { teamId: x, position: 1 },
    { teamId: y, position: 2 },
  ];
  const draft: ScheduleDraft = {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [
      {
        dayIndex: 1,
        date: day,
        startTime: "09:00",
        targetEndTime: null,
        roundCount: 2,
        categoryIds: null,
      },
    ],
    breaks: [
      {
        dayIndex: 1,
        afterRound: 2,
        kind: "rupture",
        label: "Libre",
        minutes: 20,
        workshopId: wf,
        ruptureFormat: "free",
        sortOrder: 0,
      },
    ],
    matches: [
      {
        phase: "rotation",
        round: 1,
        workshopId: w1,
        groupId: catA,
        teams: pair(a[0], a[1]),
      },
      {
        phase: "rotation",
        round: 1,
        workshopId: w2,
        groupId: catB,
        teams: pair(b[0], b[1]),
      },
      {
        phase: "rotation",
        round: 2,
        workshopId: w1,
        groupId: catA,
        teams: pair(a[1], a[2]),
      },
    ],
  };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [
    t.id,
    JSON.stringify(draft),
  ]);
  const wref = (
    id: string,
    label: string,
    inRotation: boolean,
    isRupture: boolean,
  ) => ({
    id,
    label,
    locationLabel: "Terrain 1",
    ruleType: "versus",
    durationMinutes: 10,
    inRotation,
    isRupture,
    ruptureFormat: "together" as const,
  });
  const allTeams = [...a.map((id) => [id, catA]), ...b.map((id) => [id, catB])];
  const snapshot = buildSnapshot(draft, {
    tournament: {
      id: t.id,
      name: "Tournoi finale",
      slug,
      startsOn: day,
      endsOn: day,
    },
    teams: allTeams.map(([id, categoryId], i) => ({
      id,
      number: i + 1,
      name: `Équipe ${i + 1}`,
      categoryId,
      groupId: categoryId,
      status: "confirmed",
    })),
    workshops: [
      wref(w1, "Foot", true, false),
      wref(w2, "Basket", true, false),
      wref(wf, "Libre", false, true),
    ],
    categories: [
      { id: catA, label: "11-14 ans" },
      { id: catB, label: "15-17 ans" },
    ],
    groups: [],
    generatedAt: new Date().toISOString(),
  });
  // Toutes les équipes classées figurent au planning publié (comme en vrai, où chacune a des
  // rencontres) : final_qualify ne retient que les équipes de l'instantané publié.
  snapshot.teams = allTeams.map(([id, categoryId], i) => ({
    teamId: id,
    number: i + 1,
    name: `Équipe ${i + 1}`,
    categoryId,
  }));
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [
    t.id,
    JSON.stringify(snapshot),
  ]);
  await db.query(
    "update tournaments set status = 'in_progress' where id = $1",
    [t.id],
  );
  const m = await db.query<{ id: string; round: number; workshop_id: string }>(
    "select id, round, workshop_id from matches where tournament_id = $1",
    [t.id],
  );
  const breakId = (
    await one<{ id: string }>(
      "select id from schedule_breaks where tournament_id = $1",
      [t.id],
    )
  ).id;
  return {
    id: t.id,
    slug,
    catA,
    catB,
    w1,
    w2,
    wf,
    breakId,
    a,
    b,
    m: {
      a1: m.find((r) => r.round === 1 && r.workshop_id === w1)!.id,
      b1: m.find((r) => r.round === 1 && r.workshop_id === w2)!.id,
    },
  };
}

const hex64 = () =>
  (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

async function staff(
  s: Seeded,
  role: string,
  workshopIds: string[] = [],
): Promise<string> {
  const u = await createUser({ anonymous: true });
  const tok = await one<{ id: string }>(
    `insert into staff_tokens (tournament_id, token_hash, label, staff_role, workshop_ids, expires_at)
     values ($1, $2, 'Accès', $3, $4, now() + interval '1 day') returning id`,
    [s.id, hex64(), role, workshopIds],
  );
  await db.query(
    "insert into staff_grants (token_id, user_id, display_name) values ($1, $2, 'Samir')",
    [tok.id, u],
  );
  return u;
}

const OPTS: BracketOptions = { thirdPlace: false, placementMatches: false };
const plan = (
  format: Exclude<FinalsFormat, "none" | "custom">,
  n: number,
  opts: Partial<BracketOptions> = {},
) => JSON.stringify(buildBracket(format, n, { ...OPTS, ...opts }));

const QUALIFY = "select public.final_qualify($1, $2, $3, $4)";
const qualify = (
  userId: string,
  s: Seeded,
  ranked: string[],
  p: string,
  category = s.catA,
) => callAs(userId, QUALIFY, [s.id, category, ranked, p]);

type MatchRow = {
  id: string;
  idx: number;
  round: number;
  stage: string;
  label: string;
  team_a: string | null;
  team_b: string | null;
  source_a: unknown;
  source_b: unknown;
  places: number[] | null;
  winner: string | null;
  decided_by: string | null;
  forfeit_team: string | null;
  shootout_a: number | null;
  shootout_b: number | null;
  done: boolean;
};
const matches = (s: Seeded, category = s.catA) =>
  db.query<MatchRow>(
    "select * from final_matches where tournament_id = $1 and category_id = $2 order by idx",
    [s.id, category],
  );
const bracket = (s: Seeded, category = s.catA) =>
  one<{ seeds: string[]; prelim_ranks: number[] } | undefined>(
    "select seeds, prelim_ranks from final_brackets where tournament_id = $1 and category_id = $2",
    [s.id, category],
  );
const periods = (matchId: string) =>
  db.query<{
    idx: number;
    label: string;
    minutes: number;
    mode: string;
    extra: boolean;
    entered_at: Date | null;
  }>(
    "select idx, label, minutes, mode, extra, entered_at from final_periods where match_id = $1 order by idx",
    [matchId],
  );

const SAVE = "select public.final_save_period($1, $2, $3, $4, $5, $6)";
const savePeriod = (
  userId: string,
  matchId: string,
  idx: number,
  a: number | null,
  b: number | null,
  side: string | null = null,
  reason: string | null = null,
) => callAs(userId, SAVE, [matchId, idx, a, b, side, reason]);
const FINISH = "select public.final_finish($1, $2, $3, $4, $5)";
const finish = (
  userId: string,
  matchId: string,
  winner: string | null = null,
  reason: string | null = null,
  shoot: [number | null, number | null] = [null, null],
) => callAs(userId, FINISH, [matchId, winner, shoot[0], shoot[1], reason]);
const FORFEIT = "select public.final_forfeit($1, $2, $3)";

/** Saisit toutes les périodes (mode score) : la première p à pa–pb, les autres 0–0. */
async function playScore(
  userId: string,
  matchId: string,
  pa: number,
  pb: number,
) {
  const ps = await periods(matchId);
  for (const p of ps) {
    if (p.mode === "score")
      await savePeriod(
        userId,
        matchId,
        p.idx,
        p.idx === 0 ? pa : 0,
        p.idx === 0 ? pb : 0,
      );
    else await savePeriod(userId, matchId, p.idx, 0, 0); // point au vainqueur : période nulle
  }
}

beforeAll(async () => {
  const c54 = (
    await one<{ id: string }>("select id from committees where code = '54'")
  ).id;
  const c57 = (
    await one<{ id: string }>("select id from committees where code = '57'")
  ).id;
  const programId = (
    await one<{ id: string }>(
      "select id from programs where slug = 'ufostreet'",
    )
  ).id;
  const seasonId = (
    await one<{ id: string }>("select id from seasons where is_current")
  ).id;
  const classicActivity = (
    await one<{ id: string }>(
      "select id from activities where program_id = $1 and family_id = 'classic' limit 1",
      [programId],
    )
  ).id;
  const ruptureActivity = (
    await one<{ id: string }>(
      "select id from activities where program_id = $1 and name = 'Agilité'",
      [programId],
    )
  ).id;
  const manager54 = await createUser();
  const manager57 = await createUser();
  await db.query(
    `insert into role_assignments (user_id, role, committee_id)
     values ($1, 'tournament_manager', $2), ($3, 'tournament_manager', $4)`,
    [manager54, c54, manager57, c57],
  );
  f = {
    manager54,
    manager57,
    c54,
    programId,
    seasonId,
    classicActivity,
    ruptureActivity,
  };
});

describe("_final_decide : mêmes cas que decideWinner (tests/unit/finals-score.test.ts)", () => {
  type Ctx = {
    seedA: number;
    seedB: number;
    tableWinner: "a" | "b" | null;
    extraAdded: boolean;
  };
  const ctx: Ctx = { seedA: 3, seedB: 2, tableWinner: null, extraAdded: false };
  const cases: [
    { a: number; b: number },
    "preliminary_rank" | "sudden_death" | "extra_time",
    Ctx,
  ][] = [];
  for (const rule of [
    "preliminary_rank",
    "sudden_death",
    "extra_time",
  ] as const) {
    cases.push([{ a: 5, b: 4 }, rule, ctx], [{ a: 1, b: 4 }, rule, ctx]);
  }
  cases.push(
    [{ a: 2, b: 2 }, "preliminary_rank", ctx],
    [{ a: 2, b: 2 }, "preliminary_rank", { ...ctx, seedA: 1, seedB: 4 }],
    [{ a: 2, b: 2 }, "sudden_death", ctx],
    [{ a: 2, b: 2 }, "sudden_death", { ...ctx, tableWinner: "a" }],
    [{ a: 2, b: 2 }, "extra_time", ctx],
    [{ a: 2, b: 2 }, "extra_time", { ...ctx, tableWinner: "b" }],
    [{ a: 2, b: 2 }, "extra_time", { ...ctx, extraAdded: true }],
    [
      { a: 2, b: 2 },
      "extra_time",
      { ...ctx, extraAdded: true, tableWinner: "b" },
    ],
    [{ a: 3, b: 2 }, "extra_time", { ...ctx, extraAdded: true }],
  );
  it.each(cases)("%o %s %o", async (score, rule, c) => {
    const r = await one<{ d: string }>(
      "select public._final_decide($1, $2, $3, $4, $5, $6, $7) d",
      [score.a, score.b, rule, c.seedA, c.seedB, c.tableWinner, c.extraAdded],
    );
    expect(r.d).toBe(decideWinner(score, rule, c));
  });
});

describe("droits", () => {
  it("table (scorekeeper), staff complet, chargé : qualifient ; scorer, accueil, autre comité, anonyme refusés", async () => {
    for (const role of ["scorekeeper", "full", "manager"]) {
      const s = await seed();
      const u = role === "manager" ? f.manager54 : await staff(s, role);
      await qualify(u, s, s.a, plan("semis", 4));
      expect(await matches(s)).toHaveLength(3);
    }
    const s = await seed();
    for (const ko of [
      await staff(s, "scorer", [s.w1]),
      await staff(s, "reception"),
      f.manager57,
    ]) {
      await expectRaise(qualify(ko, s, s.a, plan("semis", 4)), "FORBIDDEN");
    }
    await expectDenied(
      callAs(null, QUALIFY, [s.id, s.catA, s.a, plan("semis", 4)]),
    );
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [m0] = await matches(s);
    const reception = await staff(s, "reception");
    const calls: [string, unknown[]][] = [
      ["select public.final_cancel($1, $2)", [s.id, s.catA]],
      [
        "select public.final_set_periods($1, $2)",
        [
          m0.id,
          JSON.stringify([
            { label: "X", minutes: 3, mode: "score", workshopId: null },
          ]),
        ],
      ],
      [SAVE, [m0.id, 0, 1, 0, null, null]],
      ["select public.final_add_extra($1)", [m0.id]],
      [FINISH, [m0.id, null, null, null, null]],
      [FORFEIT, [m0.id, s.a[0], null]],
    ];
    for (const [sql, params] of calls) {
      await expectRaise(callAs(reception, sql, params), "FORBIDDEN");
      await expectDenied(callAs(null, sql, params));
    }
    // Rencontre inconnue : même code que l'absence de droits.
    await expectRaise(
      callAs(f.manager54, SAVE, [crypto.randomUUID(), 0, 1, 0, null, null]),
      "FORBIDDEN",
    );
  });

  it("anonyme : public_finals exécutable, tables illisibles ; staff : tables illisibles (RLS)", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    for (const table of [
      "final_brackets",
      "final_matches",
      "final_periods",
      "final_corrections",
    ]) {
      await expectDenied(callAs(null, `select * from ${table}`));
      expect(
        await callAs(await staff(s, "scorekeeper"), `select * from ${table}`),
        table,
      ).toEqual([]);
    }
    expect(
      (
        await callAs(
          f.manager54,
          "select * from final_matches where tournament_id = $1",
          [s.id],
        )
      ).length,
    ).toBe(3);
    const r = await callAs<{ p: unknown }>(
      null,
      "select public.public_finals($1) p",
      [s.slug],
    );
    expect(r[0].p).not.toBeNull();
  });

  it("tournoi non en cours : RESULTS_CLOSED", async () => {
    const s = await seed();
    await db.query("update tournaments set status = 'finished' where id = $1", [
      s.id,
    ]);
    await expectRaise(
      qualify(f.manager54, s, s.a, plan("semis", 4)),
      "RESULTS_CLOSED",
    );
  });
});

describe("final_qualify", () => {
  it("demi-finales à 4 avec petite finale : 4 rencontres, 2 avec équipes, périodes du gabarit", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    await qualify(f.manager54, s, s.a, plan("semis", 4, { thirdPlace: true }));
    expect(await bracket(s)).toEqual({
      seeds: s.a,
      prelim_ranks: [1, 2, 3, 4],
    });
    const ms = await matches(s);
    expect(
      ms.map((m) => [m.idx, m.stage, m.label, m.team_a, m.team_b, m.places]),
    ).toEqual([
      [0, "main", "Demi-finale 1", s.a[0], s.a[3], null],
      [1, "main", "Demi-finale 2", s.a[1], s.a[2], null],
      [2, "main", "Finale", null, null, [1, 2]],
      [3, "third", "Petite finale", null, null, [3, 4]],
    ]);
    expect(ms[2].source_a).toEqual({ kind: "winner", match: 0 });
    expect(ms[3].source_b).toEqual({ kind: "loser", match: 1 });
    expect(ms.every((m) => !m.done && m.winner === null)).toBe(true);
    const semi = await periods(ms[0].id);
    expect(
      semi.map((p) => [p.idx, p.label, p.minutes, p.mode, p.extra]),
    ).toEqual([
      [0, "Foot à 5", 6, "score", false],
      [1, "Foot à 5", 6, "score", false],
    ]);
    for (const m of [ms[2], ms[3]]) {
      expect(
        (await periods(m.id)).map((p) => [p.label, p.minutes, p.mode]),
      ).toEqual([
        ["Panna", 3, "winner_point"],
        ["Match urbain surprise", 3, "winner_point"],
        ["Basket 3c3", 6, "score"],
        ["Foot à 5", 6, "score"],
      ]);
    }
  });

  it("gabarits enregistrés (finals.templates) copiés ; atelier hors tournoi ignoré", async () => {
    const s = await seed();
    const templates = {
      main: [
        { label: "Panna", minutes: 4, mode: "winner_point", workshopId: s.w1 },
      ],
      final: [
        {
          label: "Foot",
          minutes: 10,
          mode: "score",
          workshopId: crypto.randomUUID(),
        },
        { label: "Basket", minutes: 8, mode: "score", workshopId: null },
      ],
    };
    await db.query(
      "update tournaments set finals = finals || jsonb_build_object('templates', $2::jsonb) where id = $1",
      [s.id, JSON.stringify(templates)],
    );
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const ms = await matches(s);
    expect(
      await db.query(
        "select label, minutes, mode, workshop_id from final_periods where match_id = $1",
        [ms[0].id],
      ),
    ).toEqual([
      { label: "Panna", minutes: 4, mode: "winner_point", workshop_id: s.w1 },
    ]);
    expect(
      await db.query(
        "select label, workshop_id from final_periods where match_id = $1 order by idx",
        [ms[2].id],
      ),
    ).toEqual([
      { label: "Foot", workshop_id: null },
      { label: "Basket", workshop_id: null },
    ]);
  });

  it("tirage : têtes de série = permutation des qualifiés, rang préliminaire conservé", async () => {
    let shuffled = false;
    for (let attempt = 0; attempt < 25 && !shuffled; attempt++) {
      const s = await seed({ finals: { format: "semis", seeding: "draw" } });
      await qualify(f.manager54, s, s.a, plan("semis", 4));
      const br = (await bracket(s))!;
      expect([...br.seeds].sort()).toEqual([...s.a].sort());
      expect(br.prelim_ranks).toEqual(
        br.seeds.map((id) => s.a.indexOf(id) + 1),
      );
      const ms = await matches(s);
      expect([ms[0].team_a, ms[0].team_b]).toEqual([br.seeds[0], br.seeds[3]]);
      shuffled = br.seeds.some((id, i) => id !== s.a[i]);
    }
    expect(shuffled).toBe(true);
  });

  it("seconde qualification : CATEGORY_QUALIFIED ; deux tables en même temps : un seul tableau", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    await expectRaise(
      qualify(f.manager54, s, s.a, plan("semis", 4)),
      "CATEGORY_QUALIFIED",
    );

    const s2 = await seed();
    const t1 = await beginAsUser(f.manager54);
    const t2 = await beginAsUser(await staff(s2, "scorekeeper"));
    try {
      await t1.q(QUALIFY, [s2.id, s2.catA, s2.a, plan("semis", 4)]);
      const second = t2.q(QUALIFY, [s2.id, s2.catA, s2.a, plan("semis", 4)]);
      const settled = second.then(
        () => null,
        (e: unknown) => e,
      );
      await waitForLockWait();
      await t1.commit();
      const err = (await settled) as { code?: string; message?: string } | null;
      expect(err).toMatchObject({
        code: "P0001",
        message: "CATEGORY_QUALIFIED",
      });
    } finally {
      await t1.rollback();
      await t2.rollback();
    }
    expect(await matches(s2)).toHaveLength(3);
  });

  it("équipes : autre catégorie, doublon, forfait, nombre incorrect → FINALS_INVALID_TEAMS", async () => {
    const s = await seed({ nA: 5 });
    const bad = [
      [s.a[0], s.a[1], s.a[2], s.b[0]],
      [s.a[0], s.a[1], s.a[2], s.a[2]],
      [s.a[0], s.a[1], s.a[2]],
      [s.a[0], s.a[1], s.a[2], s.a[3], s.a[4]],
      [s.a[0], s.a[1], s.a[2], crypto.randomUUID()],
    ];
    for (const ranked of bad)
      await expectRaise(
        qualify(f.manager54, s, ranked, plan("semis", 4)),
        "FINALS_INVALID_TEAMS",
      );
    await db.query("update teams set status = 'forfeit' where id = $1", [
      s.a[3],
    ]);
    await expectRaise(
      qualify(f.manager54, s, s.a.slice(0, 4), plan("semis", 4)),
      "FINALS_INVALID_TEAMS",
    );
    // Équipe forfait non éligible : 4 éligibles restent.
    await qualify(
      f.manager54,
      s,
      [s.a[0], s.a[1], s.a[2], s.a[4]],
      plan("semis", 4),
    );
    // Catégorie d'un autre tournoi.
    const other = await seed();
    await expectRaise(
      qualify(f.manager54, s, other.a, plan("semis", 4), other.catA),
      "CATEGORY_NOT_FOUND",
    );
  });

  it("effectif = qualifiersFor borné aux éligibles : tableau complet, classement pour tous, poule ; moins de 2 refusé", async () => {
    const s = await seed({ nA: 5, finals: { format: "full_bracket" } });
    await expectRaise(
      qualify(f.manager54, s, s.a.slice(0, 4), plan("full_bracket", 4)),
      "FINALS_INVALID_TEAMS",
    );
    await qualify(f.manager54, s, s.a, plan("full_bracket", 5));
    expect(await matches(s)).toHaveLength(4);

    const p = await seed({ nA: 3, finals: { format: "placement_all" } });
    await qualify(f.manager54, p, p.a, plan("placement_all", 3));
    expect(
      (await matches(p)).map((m) => [m.team_a, m.team_b, m.places]),
    ).toEqual([[p.a[0], p.a[1], [1, 2]]]);

    const pool = await seed({
      nA: 4,
      finals: { format: "final_pool", qualifiers: 3 },
    });
    await qualify(f.manager54, pool, pool.a.slice(0, 3), plan("final_pool", 3));
    expect(await matches(pool)).toHaveLength(3);

    // Catégorie B (2 équipes), quarts : qualifiés bornés à 2.
    const q = await seed({ finals: { format: "quarters" } });
    await qualify(f.manager54, q, q.b, plan("quarters", 2), q.catB);
    expect((await matches(q, q.catB)).map((m) => m.label)).toEqual(["Finale"]);
    await callAs(f.manager54, "select public.final_cancel($1, $2)", [
      q.id,
      q.catB,
    ]);
    await db.query("update teams set status = 'forfeit' where id = $1", [
      q.b[1],
    ]);
    await expectRaise(
      qualify(f.manager54, q, [q.b[0]], plan("quarters", 2), q.catB),
      "FINALS_INVALID_TEAMS",
    );
  });

  it("équipe inscrite sur place après la publication (absente du planning publié) : ne bloque pas, ne se qualifie pas", async () => {
    const s = await seed({ nA: 4, finals: { format: "full_bracket" } });
    const { id: late } = await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, 97, 'Équipe tardive', 'Sam Durand', 'sam@example.org', 'confirmed', 'onsite') returning id`,
      [s.id, s.catA],
    );
    // Hors des équipes classées : ni dans l'ordre, ni dans l'effectif attendu (4, pas 5).
    await expectRaise(
      qualify(f.manager54, s, [...s.a, late], plan("full_bracket", 5)),
      "FINALS_INVALID_TEAMS",
    );
    await expectRaise(
      qualify(f.manager54, s, [s.a[0], s.a[1], s.a[2], late], plan("full_bracket", 4)),
      "FINALS_INVALID_TEAMS",
    );
    await qualify(f.manager54, s, s.a, plan("full_bracket", 4));
    expect(await bracket(s)).toMatchObject({ seeds: s.a });
  });

  it("poule finale de plus de 20 équipes : FINALS_INVALID_TEAMS (avant la limite de 200 rencontres)", async () => {
    const s = await seed({ nA: 21, finals: { format: "final_pool", qualifiers: 21 } });
    await expectRaise(qualify(f.manager54, s, s.a, plan("final_pool", 21)), "FINALS_INVALID_TEAMS");
    expect(await bracket(s)).toBeUndefined();
  });

  it("format aucun / personnalisé / absent : FINALS_FORMAT_UNSUPPORTED", async () => {
    for (const format of ["none", "custom"] as const) {
      const s = await seed({ finals: { format, qualifiers: 4 } });
      await expectRaise(
        qualify(f.manager54, s, s.a, plan("semis", 4)),
        "FINALS_FORMAT_UNSUPPORTED",
      );
    }
    const s = await seed();
    await db.query(
      `update tournaments set finals = '{"mode":"final"}' where id = $1`,
      [s.id],
    );
    await expectRaise(
      qualify(f.manager54, s, s.a, plan("semis", 4)),
      "FINALS_FORMAT_UNSUPPORTED",
    );
  });

  it("tableau mal formé : INVALID_FORM", async () => {
    const s = await seed();
    const good = buildBracket("semis", 4, OPTS);
    const bad: unknown[] = [
      null,
      [],
      { matches: [] },
      { matches: good.matches.map((m) => ({ ...m, index: m.index + 1 })) },
      { matches: [{ ...good.matches[0], a: { kind: "seed", seed: 5 } }] },
      { matches: [{ ...good.matches[0], a: { kind: "winner", match: 0 } }] },
      { matches: [{ ...good.matches[0], b: good.matches[0].a }] },
      { matches: [{ ...good.matches[0], stage: "other" }] },
      { matches: [{ ...good.matches[0], places: [1] }] },
      { matches: [{ ...good.matches[0], round: "x" }] },
      { matches: good.matches, byes: [{ seed: 2, toMatch: 0, side: "a" }] },
      // Tête de série 4 absente (1–2 et 2–3) : chaque qualifié doit jouer.
      {
        matches: good.matches.map((m, i) =>
          i === 0 ? { ...m, b: good.matches[1].a } : m,
        ),
      },
    ];
    for (const p of bad)
      await expectRaise(
        qualify(f.manager54, s, s.a, JSON.stringify(p)),
        "INVALID_FORM",
      );
    expect(await bracket(s)).toBeUndefined();
  });

  it("demi-finales à 3 : la tête de série 1 est déjà en finale (exemption), aucune rencontre sans adversaire", async () => {
    const s = await seed({
      nA: 3,
      finals: { format: "semis", thirdPlace: true },
    });
    const p = buildBracket("semis", 3, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(p.byes).toEqual([{ seed: 1, toMatch: 1, side: "a" }]);
    await qualify(f.manager54, s, s.a, JSON.stringify(p));
    const ms = await matches(s);
    expect(ms.map((m) => [m.label, m.team_a, m.team_b])).toEqual([
      ["Demi-finale 1", s.a[1], s.a[2]],
      ["Finale", s.a[0], null],
    ]);
    // La finale n'est pas prête tant que la demi-finale n'est pas jouée.
    await expectRaise(
      savePeriod(f.manager54, ms[1].id, 2, 1, 0),
      "FINAL_NOT_READY",
    );
    await playScore(f.manager54, ms[0].id, 1, 2);
    await finish(f.manager54, ms[0].id);
    expect((await matches(s))[1]).toMatchObject({
      team_a: s.a[0],
      team_b: s.a[2],
    });
  });
});

describe("saisie et fin d'une rencontre", () => {
  it("périodes saisies puis final_finish : vainqueur en finale, perdant en petite finale", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4, { thirdPlace: true }));
    const [semi1, , fin, third] = await matches(s);
    await savePeriod(table, semi1.id, 0, 3, 1);
    // Rencontre incomplète : FINAL_NOT_READY.
    await expectRaise(finish(table, semi1.id), "FINAL_NOT_READY");
    await savePeriod(table, semi1.id, 1, 0, 4);
    const ps = await periods(semi1.id);
    expect(ps.every((p) => p.entered_at !== null)).toBe(true);
    await finish(table, semi1.id);
    const after = await matches(s);
    expect(after[0]).toMatchObject({
      winner: s.a[3],
      decided_by: "score",
      done: true,
    });
    expect(after[2]).toMatchObject({
      id: fin.id,
      team_a: s.a[3],
      team_b: null,
    });
    expect(after[3]).toMatchObject({
      id: third.id,
      team_a: s.a[0],
      team_b: null,
    });
    // Rejeu identique (double clic) : rien ne change, pas de motif exigé.
    await finish(table, semi1.id);
    await savePeriod(table, semi1.id, 1, 0, 4);
    expect(
      await db.query("select 1 from final_corrections where match_id = $1", [
        semi1.id,
      ]),
    ).toHaveLength(0);
  });

  it("formes de saisie : point au vainqueur (vainqueur ou deux scores), score, effacement ; formes invalides refusées", async () => {
    const s = await seed({ finals: { format: "final" } });
    await qualify(f.manager54, s, s.a.slice(0, 2), plan("final", 2));
    const [fin] = await matches(s);
    const row = (idx: number) =>
      one<{
        score_a: number | null;
        score_b: number | null;
        winner_side: string | null;
        entered_at: Date | null;
      }>(
        "select score_a, score_b, winner_side, entered_at from final_periods where match_id = $1 and idx = $2",
        [fin.id, idx],
      );
    await savePeriod(f.manager54, fin.id, 0, null, null, "b");
    expect(await row(0)).toMatchObject({
      score_a: null,
      score_b: null,
      winner_side: "b",
    });
    await savePeriod(f.manager54, fin.id, 1, 3, 1);
    expect(await row(1)).toMatchObject({ winner_side: "a" });
    await savePeriod(f.manager54, fin.id, 1, 2, 2);
    expect(await row(1)).toMatchObject({ winner_side: null, score_a: 2 });
    await savePeriod(f.manager54, fin.id, 1, null, null);
    expect((await row(1)).entered_at).toBeNull();
    const bad: [number, number | null, number | null, string | null][] = [
      [0, 3, 1, "b"], // vainqueur contredit par les scores
      [0, 3, null, null],
      [0, null, null, "c"],
      [2, null, null, "a"], // mode score sans scores
      [2, 1, 0, "a"],
      [2, -1, 0, null],
      [7, 1, 0, null], // période inconnue
    ];
    for (const [idx, a, b, side] of bad)
      await expectRaise(
        savePeriod(f.manager54, fin.id, idx, a, b, side),
        "INVALID_FORM",
      );
  });

  it("égalité, règle preliminary_rank : le meilleur rang préliminaire gagne (pas le numéro de tête de série)", async () => {
    for (let attempt = 0; attempt < 25; attempt++) {
      const s = await seed({
        finals: {
          format: "semis",
          seeding: "draw",
          tieBreak: "preliminary_rank",
        },
      });
      await qualify(f.manager54, s, s.a, plan("semis", 4));
      const br = (await bracket(s))!;
      const [semi] = await matches(s);
      const rank = (id: string) => s.a.indexOf(id) + 1;
      // Cas probant : la tête de série 1 a un moins bon rang préliminaire que la 4.
      if (rank(semi.team_a!) < rank(semi.team_b!)) continue;
      expect(br.seeds[0]).toBe(semi.team_a);
      await playScore(f.manager54, semi.id, 2, 2);
      await finish(f.manager54, semi.id, semi.team_a); // désignation ignorée : la règle décide
      expect((await matches(s))[0]).toMatchObject({
        winner: semi.team_b,
        decided_by: "prelim",
        done: true,
      });
      return;
    }
    throw new Error("Aucun tirage probant en 25 essais");
  });

  it("égalité, mort subite : FINAL_WINNER_REQUIRED sans vainqueur ; vainqueur désigné et tirs au but enregistrés", async () => {
    const s = await seed({
      finals: { format: "semis", tieBreak: "sudden_death" },
    });
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi] = await matches(s);
    await playScore(f.manager54, semi.id, 1, 1);
    await expectRaise(finish(f.manager54, semi.id), "FINAL_WINNER_REQUIRED");
    await expectRaise(finish(f.manager54, semi.id, s.b[0]), "INVALID_TEAM");
    await expectRaise(
      callAs(f.manager54, "select public.final_add_extra($1)", [semi.id]),
      "FINAL_EXTRA_INVALID",
    );
    await finish(f.manager54, semi.id, s.a[3], null, [4, 5]);
    expect((await matches(s))[0]).toMatchObject({
      winner: s.a[3],
      decided_by: "table",
      shootout_a: 4,
      shootout_b: 5,
      done: true,
    });
    expect((await matches(s))[2].team_a).toBe(s.a[3]);
  });

  it("égalité, prolongation : final_add_extra puis égalité persistante → la table désigne", async () => {
    const s = await seed({
      finals: { format: "semis", tieBreak: "extra_time" },
    });
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi, semi2] = await matches(s);
    const EXTRA = "select public.final_add_extra($1)";
    await expectRaise(
      callAs(f.manager54, EXTRA, [semi.id]),
      "FINAL_EXTRA_INVALID",
    ); // périodes non saisies
    await playScore(f.manager54, semi.id, 2, 2);
    await expectRaise(
      finish(f.manager54, semi.id, s.a[0]),
      "FINAL_WINNER_REQUIRED",
    ); // prolongation d'abord
    await callAs(f.manager54, EXTRA, [semi.id]);
    await expectRaise(
      callAs(f.manager54, EXTRA, [semi.id]),
      "FINAL_EXTRA_INVALID",
    ); // une seule
    const ps = await periods(semi.id);
    expect(ps.map((p) => [p.idx, p.label, p.minutes, p.mode, p.extra])).toEqual(
      [
        [0, "Foot à 5", 6, "score", false],
        [1, "Foot à 5", 6, "score", false],
        [2, "Prolongation", 3, "score", true],
      ],
    );
    await expectRaise(finish(f.manager54, semi.id), "FINAL_NOT_READY"); // prolongation non saisie
    await savePeriod(f.manager54, semi.id, 2, 1, 1);
    await expectRaise(finish(f.manager54, semi.id), "FINAL_WINNER_REQUIRED");
    await finish(f.manager54, semi.id, s.a[0]);
    expect((await matches(s))[0]).toMatchObject({
      winner: s.a[0],
      decided_by: "table",
      done: true,
    });
    // Cumul différent : pas de prolongation.
    await playScore(f.manager54, semi2.id, 3, 2);
    await expectRaise(
      callAs(f.manager54, EXTRA, [semi2.id]),
      "FINAL_EXTRA_INVALID",
    );
    await finish(f.manager54, semi2.id);
    expect((await matches(s))[2]).toMatchObject({
      team_a: s.a[0],
      team_b: s.a[1],
    });
  });

  it("poule : pas de vainqueur sur égalité (nul), rencontre terminée", async () => {
    const s = await seed({
      nA: 3,
      finals: { format: "final_pool", qualifiers: 3, tieBreak: "extra_time" },
    });
    await qualify(f.manager54, s, s.a, plan("final_pool", 3));
    const [m0, m1] = await matches(s);
    await playScore(f.manager54, m0.id, 1, 1);
    await finish(f.manager54, m0.id);
    expect((await matches(s))[0]).toMatchObject({
      winner: null,
      decided_by: "score",
      done: true,
    });
    await expectRaise(
      callAs(f.manager54, "select public.final_add_extra($1)", [m0.id]),
      "FINAL_EXTRA_INVALID",
    );
    await playScore(f.manager54, m1.id, 0, 2);
    await finish(f.manager54, m1.id);
    expect((await matches(s))[1]).toMatchObject({
      winner: m1.team_b,
      done: true,
    });
  });
});

describe("forfait en phase finale", () => {
  it("l'adversaire gagne et avance ; double forfait : le meilleur rang préliminaire avance ; correction avec motif", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    await qualify(f.manager54, s, s.a, plan("semis", 4, { thirdPlace: true }));
    const [semi] = await matches(s);
    await callAs(f.manager54, FORFEIT, [semi.id, s.a[0], null]);
    let ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: s.a[3],
      decided_by: "forfeit",
      forfeit_team: s.a[0],
      done: true,
    });
    expect([ms[2].team_a, ms[3].team_a]).toEqual([s.a[3], s.a[0]]);
    // Rejeu : rien, pas de motif exigé.
    await callAs(f.manager54, FORFEIT, [semi.id, s.a[0], null]);
    await expectRaise(
      callAs(f.manager54, FORFEIT, [semi.id, s.b[0], "x"]),
      "INVALID_TEAM",
    );
    // L'autre équipe aussi forfait : correction (motif), meilleur rang préliminaire (a[0]).
    await expectRaise(
      callAs(f.manager54, FORFEIT, [semi.id, s.a[3], null]),
      "CORRECTION_REASON_REQUIRED",
    );
    await callAs(f.manager54, FORFEIT, [
      semi.id,
      s.a[3],
      "Les deux équipes absentes",
    ]);
    ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: s.a[0],
      decided_by: "forfeit",
      forfeit_team: null,
    });
    expect([ms[2].team_a, ms[3].team_a]).toEqual([s.a[0], s.a[3]]);
    expect(
      await db.query(
        "select reason from final_corrections where match_id = $1",
        [semi.id],
      ),
    ).toEqual([{ reason: "Les deux équipes absentes" }]);
    // Annulation impossible : une rencontre est terminée.
    await expectRaise(
      callAs(f.manager54, "select public.final_cancel($1, $2)", [s.id, s.catA]),
      "FINAL_STARTED",
    );
  });

  it("forfait sur une rencontre sans ses deux équipes : FINAL_NOT_READY", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const ms = await matches(s);
    await expectRaise(
      callAs(f.manager54, FORFEIT, [ms[2].id, s.a[0], null]),
      "FINAL_NOT_READY",
    );
  });
});

describe("corrections", () => {
  it("demi-finale terminée : motif exigé ; finale non commencée → équipe remplacée ; finale lancée → FINAL_NEXT_STARTED", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4, { thirdPlace: true }));
    const [semi, semi2, fin] = await matches(s);
    await playScore(table, semi.id, 3, 1); // a[0] gagne
    await finish(table, semi.id);
    await playScore(table, semi2.id, 2, 0); // a[1] gagne
    await finish(table, semi2.id);
    expect((await matches(s))[2]).toMatchObject({
      team_a: s.a[0],
      team_b: s.a[1],
    });

    await expectRaise(
      savePeriod(table, semi.id, 0, 1, 3),
      "CORRECTION_REASON_REQUIRED",
    );
    await expectRaise(
      savePeriod(table, semi.id, 0, 1, 3, null, "x".repeat(501)),
      "INVALID_REASON",
    );
    await savePeriod(table, semi.id, 0, 1, 3, null, "Score inversé");
    let ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: s.a[3],
      decided_by: "score",
      done: true,
    });
    expect([ms[2].team_a, ms[3].team_a]).toEqual([s.a[3], s.a[0]]);
    const corr = await db.query<{
      before: { winner: string };
      after: { winner: string };
      reason: string;
      author: string;
    }>(
      "select before, after, reason, author from final_corrections where match_id = $1",
      [semi.id],
    );
    expect(corr).toHaveLength(1);
    expect(corr[0]).toMatchObject({ reason: "Score inversé", author: table });
    expect([corr[0].before.winner, corr[0].after.winner]).toEqual([
      s.a[0],
      s.a[3],
    ]);

    // Finale lancée : une correction qui change le vainqueur est refusée, rien n'est écrit.
    await db.query(
      "update final_periods set launched_at = now() where match_id = $1 and idx = 0",
      [fin.id],
    );
    await expectRaise(
      savePeriod(table, semi.id, 0, 5, 3, null, "Retour"),
      "FINAL_NEXT_STARTED",
    );
    ms = await matches(s);
    expect(ms[0].winner).toBe(s.a[3]);
    expect(ms[2].team_a).toBe(s.a[3]);
    expect(
      await db.query("select 1 from final_corrections where match_id = $1", [
        semi.id,
      ]),
    ).toHaveLength(1);
    await expectRaise(
      callAs(table, FORFEIT, [semi.id, s.a[3], "Retour"]),
      "FINAL_NEXT_STARTED",
    );
    // Correction sans changement de vainqueur : permise même finale lancée.
    await savePeriod(table, semi.id, 0, 1, 4, null, "Un but oublié");
    expect(
      await db.query("select 1 from final_corrections where match_id = $1", [
        semi.id,
      ]),
    ).toHaveLength(2);
  });

  it("correction qui ramène l'égalité sous mort subite : rencontre rouverte, équipes retirées en aval", async () => {
    const s = await seed({
      finals: { format: "semis", tieBreak: "sudden_death" },
    });
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi] = await matches(s);
    await playScore(f.manager54, semi.id, 3, 1);
    await finish(f.manager54, semi.id);
    await savePeriod(f.manager54, semi.id, 0, 1, 1, null, "Égalité en réalité");
    let ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: null,
      decided_by: null,
      done: false,
    });
    expect(ms[2].team_a).toBeNull();
    await finish(f.manager54, semi.id, s.a[0]);
    ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: s.a[0],
      decided_by: "table",
      done: true,
    });
    expect(ms[2].team_a).toBe(s.a[0]);
    // Désignation de la table conservée tant que l'égalité persiste.
    await savePeriod(f.manager54, semi.id, 1, 2, 2, null, "Seconde période");
    expect((await matches(s))[0]).toMatchObject({
      winner: s.a[0],
      decided_by: "table",
      done: true,
    });
    // Rappel de final_finish avec un autre vainqueur : correction (motif exigé).
    await expectRaise(
      finish(f.manager54, semi.id, s.a[3]),
      "CORRECTION_REASON_REQUIRED",
    );
    await finish(f.manager54, semi.id, s.a[3], "Mauvais vainqueur désigné");
    expect((await matches(s))[2].team_a).toBe(s.a[3]);
  });
});

describe("réouverture d'une rencontre terminée (final_reopen)", () => {
  const REOPEN = "select public.final_reopen($1, $2)";
  const reopen = (userId: string | null, matchId: string, reason: string | null) =>
    callAs(userId, REOPEN, [matchId, reason]);
  const corrections = (matchId: string) =>
    db.query<{
      before: { done: boolean; winner: string | null; forfeitTeam: string | null };
      after: {
        done: boolean;
        winner: string | null;
        decidedBy: string | null;
        forfeitTeam: string | null;
        periods: { idx: number; scoreA: number | null }[];
      };
      reason: string;
      author: string;
    }>(
      "select before, after, reason, author from final_corrections where match_id = $1 order by at",
      [matchId],
    );

  it("forfait de la mauvaise équipe : rouverte avec motif (périodes gardées), puis forfait de la bonne équipe", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4, { thirdPlace: true }));
    const [semi] = await matches(s);
    await savePeriod(table, semi.id, 0, 1, 0);
    // Erreur : a[0] déclarée forfait au lieu de a[3].
    await callAs(table, FORFEIT, [semi.id, s.a[0], null]);
    expect((await matches(s))[2].team_a).toBe(s.a[3]);

    await expectRaise(reopen(table, semi.id, null), "CORRECTION_REASON_REQUIRED");
    await expectRaise(reopen(table, semi.id, "  "), "CORRECTION_REASON_REQUIRED");
    await expectRaise(reopen(table, semi.id, "x".repeat(501)), "INVALID_REASON");
    for (const ko of [await staff(s, "scorer", [s.w1]), await staff(s, "reception"), f.manager57])
      await expectRaise(reopen(ko, semi.id, "Erreur"), "FORBIDDEN");
    await expectDenied(reopen(null, semi.id, "Erreur"));
    expect((await matches(s))[0].done).toBe(true);

    await reopen(table, semi.id, "Mauvaise équipe déclarée forfait");
    let ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: null,
      decided_by: null,
      forfeit_team: null,
      shootout_a: null,
      shootout_b: null,
      done: false,
    });
    // Équipes retirées en aval (finale et petite finale).
    expect([ms[2].team_a, ms[3].team_a]).toEqual([null, null]);
    // Périodes saisies conservées.
    expect((await periods(semi.id)).map((p) => p.entered_at !== null)).toEqual([true, false]);
    const corr = await corrections(semi.id);
    expect(corr).toHaveLength(1);
    expect(corr[0]).toMatchObject({ reason: "Mauvaise équipe déclarée forfait", author: table });
    expect(corr[0].before).toMatchObject({ done: true, winner: s.a[3], forfeitTeam: s.a[0] });
    expect(corr[0].after).toMatchObject({ done: false, winner: null, decidedBy: null, forfeitTeam: null });
    expect(corr[0].after.periods[0]).toMatchObject({ idx: 0, scoreA: 1 });
    // Journal : identifiants seulement (ni motif ni nom).
    const log = await one<{ actor_id: string; entity_id: string; details: Record<string, unknown> }>(
      "select actor_id, entity_id, details from audit_log where action = 'final.reopened' and entity_id = $1",
      [semi.id],
    );
    expect(log).toEqual({
      actor_id: table,
      entity_id: semi.id,
      details: { tournament_id: s.id, category_id: s.catA, match_id: semi.id },
    });

    // Rejeu (double envoi) : rencontre déjà rouverte, rien n'est écrit.
    await reopen(table, semi.id, "Mauvaise équipe déclarée forfait");
    expect(await corrections(semi.id)).toHaveLength(1);

    // Forfait de la bonne équipe : rencontre non terminée, pas de motif exigé.
    await callAs(table, FORFEIT, [semi.id, s.a[3], null]);
    ms = await matches(s);
    expect(ms[0]).toMatchObject({
      winner: s.a[0],
      decided_by: "forfeit",
      forfeit_team: s.a[3],
      done: true,
    });
    expect([ms[2].team_a, ms[3].team_a]).toEqual([s.a[0], s.a[3]]);
  });

  it("double forfait : rouvert, puis la rencontre se joue normalement", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi] = await matches(s);
    await callAs(f.manager54, FORFEIT, [semi.id, s.a[0], null]);
    await callAs(f.manager54, FORFEIT, [semi.id, s.a[3], "Les deux absentes"]);
    expect((await matches(s))[0]).toMatchObject({ forfeit_team: null, decided_by: "forfeit", done: true });

    await reopen(f.manager54, semi.id, "Les deux équipes sont finalement là");
    expect((await matches(s))[0]).toMatchObject({ winner: null, decided_by: null, done: false });
    expect((await matches(s))[2].team_a).toBeNull();
    await playScore(f.manager54, semi.id, 0, 2);
    await finish(f.manager54, semi.id);
    const ms = await matches(s);
    expect(ms[0]).toMatchObject({ winner: s.a[3], decided_by: "score", done: true });
    expect(ms[2].team_a).toBe(s.a[3]);
    expect(await corrections(semi.id)).toHaveLength(2);
  });

  it("rencontre suivante commencée : FINAL_NEXT_STARTED, rien n'est écrit", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi, semi2, fin] = await matches(s);
    await playScore(f.manager54, semi.id, 2, 0);
    await finish(f.manager54, semi.id);
    await playScore(f.manager54, semi2.id, 2, 0);
    await finish(f.manager54, semi2.id);
    await savePeriod(f.manager54, fin.id, 0, 1, 0);
    await expectRaise(reopen(f.manager54, semi.id, "Erreur"), "FINAL_NEXT_STARTED");
    const ms = await matches(s);
    expect(ms[0]).toMatchObject({ winner: s.a[0], done: true });
    expect(ms[2].team_a).toBe(s.a[0]);
    expect(await corrections(semi.id)).toHaveLength(0);
    // Finale effacée : la demi-finale se rouvre.
    await savePeriod(f.manager54, fin.id, 0, null, null);
    await reopen(f.manager54, semi.id, "Erreur");
    expect((await matches(s))[2].team_a).toBeNull();
  });
});

describe("composition et annulation", () => {
  it("final_set_periods : remplace avant le lancement ; FINAL_STARTED après ; formes invalides refusées", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi, semi2] = await matches(s);
    const SET = "select public.final_set_periods($1, $2)";
    await callAs(f.manager54, SET, [
      semi.id,
      JSON.stringify([
        { label: "Panna", minutes: 3, mode: "winner_point", workshopId: s.w1 },
        { label: "Basket", minutes: 5, mode: "score", workshopId: null },
        { label: "Foot", minutes: 7, mode: "score", workshopId: null },
      ]),
    ]);
    expect(
      (await periods(semi.id)).map((p) => [p.idx, p.label, p.minutes, p.mode]),
    ).toEqual([
      [0, "Panna", 3, "winner_point"],
      [1, "Basket", 5, "score"],
      [2, "Foot", 7, "score"],
    ]);
    const p = (o: Record<string, unknown>) =>
      JSON.stringify([
        { label: "A", minutes: 3, mode: "score", workshopId: null, ...o },
      ]);
    const bad = [
      "[]",
      JSON.stringify(
        Array.from({ length: 7 }, () => ({
          label: "A",
          minutes: 3,
          mode: "score",
          workshopId: null,
        })),
      ),
      p({ minutes: 0 }),
      p({ minutes: 31 }),
      p({ minutes: 2.5 }),
      p({ mode: "points" }),
      p({ label: " " }),
      p({ label: "x".repeat(61) }),
      p({ workshopId: crypto.randomUUID() }),
      p({ workshopId: "pas-un-uuid" }),
    ];
    for (const b of bad)
      await expectRaise(
        callAs(f.manager54, SET, [semi2.id, b]),
        "INVALID_FORM",
      );
    await db.query(
      "update final_periods set launched_at = now() where match_id = $1 and idx = 0",
      [semi2.id],
    );
    await expectRaise(
      callAs(f.manager54, SET, [semi2.id, p({})]),
      "FINAL_STARTED",
    );
    await savePeriod(f.manager54, semi.id, 0, null, null, "a");
    await expectRaise(
      callAs(f.manager54, SET, [semi.id, p({})]),
      "FINAL_STARTED",
    );
  });

  it("final_cancel : avant tout lancement → tableau supprimé ; après lancement ou saisie → FINAL_STARTED", async () => {
    const s = await seed();
    const CANCEL = "select public.final_cancel($1, $2)";
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi] = await matches(s);
    await db.query(
      "update final_periods set launched_at = now() where match_id = $1 and idx = 0",
      [semi.id],
    );
    await expectRaise(
      callAs(f.manager54, CANCEL, [s.id, s.catA]),
      "FINAL_STARTED",
    );
    await db.query(
      "update final_periods set launched_at = null where match_id = $1",
      [semi.id],
    );
    await savePeriod(f.manager54, semi.id, 0, 1, 0);
    await expectRaise(
      callAs(f.manager54, CANCEL, [s.id, s.catA]),
      "FINAL_STARTED",
    );
    await savePeriod(f.manager54, semi.id, 0, null, null); // saisie effacée
    await callAs(await staff(s, "scorekeeper"), CANCEL, [s.id, s.catA]);
    expect(await bracket(s)).toBeUndefined();
    expect(await matches(s)).toEqual([]);
    expect(
      await db.query("select 1 from final_periods where match_id = $1", [
        semi.id,
      ]),
    ).toEqual([]);
    // Sans tableau : rien. Nouvelle qualification possible.
    await callAs(f.manager54, CANCEL, [s.id, s.catA]);
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    expect(await matches(s)).toHaveLength(3);
  });
});

describe("verrou du classement préliminaire (CATEGORY_QUALIFIED)", () => {
  function duel(x: string, y: string, sa: number, sb: number) {
    const res = (p: number, q: number) =>
      (p > q ? ["win", 4] : p === q ? ["draw", 2] : ["loss", 1]) as [
        string,
        number,
      ];
    const [oa, pa] = res(sa, sb);
    const [ob, pb] = res(sb, sa);
    return JSON.stringify([
      {
        teamId: x,
        score: sa,
        points: pa,
        outcome: oa,
        goalsFor: sa,
        goalsAgainst: sb,
        forfeit: false,
        card: null,
      },
      {
        teamId: y,
        score: sb,
        points: pb,
        outcome: ob,
        goalsFor: sb,
        goalsAgainst: sa,
        forfeit: false,
        card: null,
      },
    ]);
  }
  const SAVE_RESULT = "select public.save_match_result($1, $2, $3, $4)";

  it("écritures de la catégorie qualifiée refusées, l'autre catégorie libre ; de nouveau permises après annulation", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    // Une saisie existante (correction ensuite) et un tirage existant (effacement ensuite).
    await callAs(table, SAVE_RESULT, [
      s.m.a1,
      0,
      duel(s.a[0], s.a[1], 3, 1),
      null,
    ]);
    await qualify(table, s, s.a, plan("semis", 4));

    const locked: [string, () => Promise<unknown>][] = [
      [
        "correction",
        () =>
          callAs(table, SAVE_RESULT, [
            s.m.a1,
            1,
            duel(s.a[0], s.a[1], 3, 2),
            "x",
          ]),
      ],
      [
        "forfait de journée",
        () => callAs(table, "select public.declare_day_forfeit($1)", [s.a[2]]),
      ],
      [
        "forfait (accueil)",
        async () =>
          callAs(
            await staff(s, "reception"),
            "select public.mark_forfeit($1)",
            [s.a[2]],
          ),
      ],
      [
        "11 Story",
        () =>
          callAs(table, "select public.save_story_result($1, $2, true, 3)", [
            s.id,
            s.a[0],
          ]),
      ],
      [
        "tirage",
        () =>
          callAs(table, "select public.set_tie_draw($1, $2, $3)", [
            s.id,
            s.catA,
            [s.a[1], s.a[0]],
          ]),
      ],
      [
        "fermeture d'atelier",
        () =>
          callAs(
            table,
            "select public.set_workshop_closed($1, true, 'Pluie')",
            [s.w1],
          ),
      ],
      [
        "bonus",
        () =>
          callAs(
            f.manager54,
            "update teams set bonus_points = 2 where id = $1",
            [s.a[0]],
          ),
      ],
      [
        "rencontre libre",
        () =>
          callAs(table, "select public.create_free_match($1, $2, $3, $4)", [
            s.id,
            s.breakId,
            s.wf,
            [s.a[0], s.a[1]],
          ]),
      ],
    ];
    for (const [label, write] of locked) {
      try {
        await expectRaise(write(), "CATEGORY_QUALIFIED");
      } catch (e) {
        throw new Error(`${label} : ${(e as Error).message}`);
      }
    }
    // Catégorie B (non qualifiée) et autres colonnes d'équipe : permis.
    await callAs(table, SAVE_RESULT, [
      s.m.b1,
      0,
      duel(s.b[0], s.b[1], 2, 0),
      null,
    ]);
    await callAs(table, "select public.save_story_result($1, $2, true, 3)", [
      s.id,
      s.b[0],
    ]);
    await callAs(
      table,
      "select public.set_workshop_closed($1, true, 'Pluie')",
      [s.w2],
    );
    await callAs(
      f.manager54,
      "update teams set bonus_points = 4, name = name || ' bis' where id = $1",
      [s.b[0]],
    );
    await callAs(
      f.manager54,
      "update teams set referent_phone = '0600000000' where id = $1",
      [s.a[0]],
    );

    await callAs(table, "select public.final_cancel($1, $2)", [s.id, s.catA]);
    for (const [label, write] of locked) {
      if (label === "forfait (accueil)") continue; // a[2] déjà forfait par le forfait de journée
      await write();
    }
    expect(
      (
        await one<{ bonus_points: number }>(
          "select bonus_points from teams where id = $1",
          [s.a[0]],
        )
      ).bonus_points,
    ).toBe(2);
  });

  it("équipes : changement de catégorie, statut hors confirmée ↔ présente, suppression refusés ; pointage permis ; suppression du tournoi permise", async () => {
    const s = await seed({ nA: 6 });
    // a[5] en liste d'attente avant la qualification (non éligible).
    await db.query("update teams set status = 'waitlisted' where id = $1", [
      s.a[5],
    ]);
    await qualify(f.manager54, s, s.a.slice(0, 4), plan("semis", 4));
    const extraB = (
      await one<{ id: string }>(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, 99, $3, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
        [s.id, s.catB, `Équipe B ${crypto.randomUUID().slice(0, 6)}`],
      )
    ).id;
    const set = (col: string, value: string, id: string) =>
      db.query(`update teams set ${col} = $1 where id = $2`, [value, id]);

    const locked: [string, () => Promise<unknown>][] = [
      ["vers la catégorie qualifiée", () => set("category_id", s.catA, extraB)],
      ["hors de la catégorie qualifiée", () => set("category_id", s.catB, s.a[4])],
      ...["waitlisted", "rejected", "pending", "forfeit"].map(
        (st): [string, () => Promise<unknown>] => [
          `statut ${st}`,
          () => set("status", st, s.a[4]),
        ],
      ),
      [
        "suppression",
        () => db.query("delete from teams where id = $1", [s.a[4]]),
      ],
      [
        "suppression d'une qualifiée",
        () => db.query("delete from teams where id = $1", [s.a[0]]),
      ],
    ];
    for (const [label, write] of locked) {
      try {
        await expectRaise(write(), "CATEGORY_QUALIFIED");
      } catch (e) {
        throw new Error(`${label} : ${(e as Error).message}`);
      }
    }
    // Sortie de la liste d'attente : refusée aussi.
    await expectRaise(set("status", "confirmed", s.a[5]), "CATEGORY_QUALIFIED");

    // Nouvelle équipe dans la catégorie qualifiée (inscription sur place) : refusée ; catégorie B libre.
    const insertTeam = (category: string) =>
      db.query(
        `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
         values ($1, $2, 98, $3, 'Sam Durand', 'sam@example.org', 'present', 'onsite') returning id`,
        [s.id, category, `Équipe tardive ${crypto.randomUUID().slice(0, 6)}`],
      );
    await expectRaise(insertTeam(s.catA), "CATEGORY_QUALIFIED");
    const lateB = (await insertTeam(s.catB)) as unknown as { id: string }[];
    await db.query("delete from teams where id = $1", [lateB[0].id]);

    // Pointage du jour J (confirmée ↔ présente) permis ; catégorie B libre.
    await set("status", "present", s.a[0]);
    await set("status", "confirmed", s.a[0]);
    await set("status", "waitlisted", extraB);
    await db.query("delete from teams where id = $1", [extraB]);

    // Annulation : de nouveau permis.
    await callAs(f.manager54, "select public.final_cancel($1, $2)", [
      s.id,
      s.catA,
    ]);
    await set("category_id", s.catB, s.a[4]);
    await set("status", "waitlisted", s.a[4]);

    // Suppression du tournoi (cascade) avec une catégorie qualifiée : permise.
    const s2 = await seed();
    await qualify(f.manager54, s2, s2.a, plan("semis", 4));
    // Garde « brouillon seulement » levée le temps de la suppression (une transaction).
    await db.query(
      `begin;
       alter table tournaments disable trigger tournaments_delete_guard;
       delete from tournaments where id = '${s2.id}';
       alter table tournaments enable trigger tournaments_delete_guard;
       commit;`,
    );
    expect(
      await db.query("select 1 from teams where tournament_id = $1", [s2.id]),
    ).toHaveLength(0);
  });
});

describe("public_finals et bonus", () => {
  it("versus : barème de l'atelier des gabarits, sinon du premier atelier en duel, sinon 4/2/2", async () => {
    const s = await seed();
    const versus = async () =>
      (
        await one<{ p: { versus: unknown } }>(
          "select public.public_finals($1) p",
          [s.slug],
        )
      ).p.versus;
    const setRule = (id: string, rule: object, sortOrder: number) =>
      db.query(
        "update workshops set rule = $2, sort_order = $3 where id = $1",
        [id, JSON.stringify(rule), sortOrder],
      );
    await setRule(s.w2, { type: "versus", win: 5, draw: 2, loss: 1, tieCountsAsWin: true }, 2);
    await setRule(s.w1, { type: "versus", win: 3, draw: 1, loss: 0 }, 1);
    expect(await versus()).toEqual({ win: 3, draw: 1, loss: 0, tieCountsAsWin: false });

    // Gabarits : la première période dont l'atelier est un duel du tournoi l'emporte.
    const period = (workshopId: string | null) => ({
      label: "Période",
      minutes: 5,
      mode: "score",
      workshopId,
    });
    const templates = {
      main: [period(null), period(crypto.randomUUID()), period(s.wf)],
      final: [period(s.w2), period(s.w1)],
    };
    await db.query(
      "update tournaments set finals = finals || jsonb_build_object('templates', $2::jsonb) where id = $1",
      [s.id, JSON.stringify(templates)],
    );
    expect(await versus()).toEqual({ win: 5, draw: 2, loss: 1, tieCountsAsWin: true });

    // Aucun atelier en duel.
    await setRule(s.w1, { type: "cooperation", success: 4, failure: 2 }, 1);
    await setRule(s.w2, { type: "cooperation", success: 4, failure: 2 }, 2);
    expect(await versus()).toEqual({ win: 4, draw: 2, loss: 2, tieCountsAsWin: false });
  });

  it("forme ; ni motif ni auteur ; null pour un planning non publié ou un slug inconnu", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    expect(
      await callAs<{ p: unknown }>(null, "select public.public_finals($1) p", [
        s.slug,
      ]),
    ).toEqual([
      {
        p: {
          seeding: "ranking",
          versus: { win: 4, draw: 2, loss: 2, tieCountsAsWin: false },
          groups: [],
          categories: [],
        },
      },
    ]);
    await qualify(f.manager54, s, s.a, plan("semis", 4, { thirdPlace: true }));
    const [semi] = await matches(s);
    await playScore(f.manager54, semi.id, 2, 1);
    await finish(f.manager54, semi.id);
    await savePeriod(f.manager54, semi.id, 0, 3, 1, null, "Motif secret");
    await db.query(
      "update final_periods set launched_at = now() where match_id = $1 and idx = 1",
      [semi.id],
    );
    type Pub = {
      categories: {
        categoryId: string;
        unitId: string;
        label: string;
        seeds: { seed: number; teamId: string; prelimRank: number; categoryId: string }[];
        matches: (Record<string, unknown> & {
          periods: Record<string, unknown>[];
        })[];
      }[];
    };
    const pub = (
      await callAs<{ p: Pub }>(null, "select public.public_finals($1) p", [
        s.slug,
      ])
    )[0].p;
    // Unités de qualification (20261225001500) : groups ajouté, le reste inchangé.
    expect(Object.keys(pub).sort()).toEqual(["categories", "groups", "seeding", "versus"]);
    // Tirage au sort : seeding "draw" lu dans la configuration du tournoi.
    await db.query(
      "update tournaments set finals = jsonb_set(finals, '{seeding}', '\"draw\"') where id = $1",
      [s.id],
    );
    const drawn = (
      await callAs<{ p: { seeding: string } }>(null, "select public.public_finals($1) p", [s.slug])
    )[0].p;
    expect(drawn.seeding).toBe("draw");
    const text = JSON.stringify(pub);
    expect(text).not.toContain("Motif secret");
    expect(text).not.toMatch(/reason|author|entered_?[bB]y/);
    expect(pub.categories).toHaveLength(1);
    const c = pub.categories[0];
    expect(c.categoryId).toBe(s.catA);
    expect(c.unitId).toBe(s.catA);
    expect(c.label).toBe("11-14 ans");
    expect(c.seeds).toEqual(
      s.a.map((teamId, i) => ({ seed: i + 1, teamId, prelimRank: i + 1, categoryId: s.catA })),
    );
    expect(c.matches.map((m) => m.label)).toEqual([
      "Demi-finale 1",
      "Demi-finale 2",
      "Finale",
      "Petite finale",
    ]);
    const m0 = c.matches[0];
    expect(Object.keys(m0).sort()).toEqual(
      [
        "id",
        "idx",
        "round",
        "stage",
        "label",
        "teamA",
        "teamB",
        "sourceA",
        "sourceB",
        "places",
        "winner",
        "decidedBy",
        "forfeitTeam",
        "shootoutA",
        "shootoutB",
        "done",
        "periods",
      ].sort(),
    );
    expect(m0).toMatchObject({
      teamA: s.a[0],
      teamB: s.a[3],
      winner: s.a[0],
      decidedBy: "score",
      done: true,
    });
    expect(c.matches[2]).toMatchObject({
      places: [1, 2],
      sourceA: { kind: "winner", match: 0 },
      teamA: s.a[0],
    });
    expect(m0.periods[0]).toEqual({
      idx: 0,
      label: "Foot à 5",
      workshopId: null,
      minutes: 6,
      mode: "score",
      extra: false,
      scoreA: 3,
      scoreB: 1,
      winnerSide: null,
      launchedAt: null,
      entered: true,
    });
    expect(m0.periods[1].launchedAt).not.toBeNull();

    await db.query(
      "update schedules set published_snapshot = null where tournament_id = $1",
      [s.id],
    );
    expect(
      (
        await callAs<{ p: unknown }>(
          null,
          "select public.public_finals($1) p",
          [s.slug],
        )
      )[0].p,
    ).toBeNull();
    expect(
      (
        await callAs<{ p: unknown }>(
          null,
          "select public.public_finals($1) p",
          ["inconnu-xyz"],
        )
      )[0].p,
    ).toBeNull();
    // Brouillon : le statut ne revient pas à « draft » (déclencheur), condition commune avec public_results.
  });

  it("public_results : clé bonus (équipes à bonus > 0)", async () => {
    const s = await seed();
    await db.query("update teams set bonus_points = 4 where id = $1", [s.a[1]]);
    await db.query("update teams set bonus_points = 2 where id = $1", [s.b[0]]);
    const r = (
      await callAs<{ p: { bonus: Record<string, number> } }>(
        null,
        "select public.public_results($1) p",
        [s.slug],
      )
    )[0].p;
    expect(r.bonus).toEqual({ [s.a[1]]: 4, [s.b[0]]: 2 });
  });
});

describe("chrono des périodes (live_launch_final)", () => {
  const LAUNCH = "select public.live_launch_final($1, $2, $3)";
  const launch = (
    userId: string | null,
    s: Seeded,
    slots: unknown,
    day = 1,
  ) => callAs(userId, LAUNCH, [s.id, day, JSON.stringify(slots)]);
  const SET = "select public.final_set_periods($1, $2)";
  const compose = (matchId: string, minutes: number[]) =>
    callAs(f.manager54, SET, [
      matchId,
      JSON.stringify(
        minutes.map((m) => ({
          label: "Foot à 5",
          minutes: m,
          mode: "score",
          workshopId: null,
        })),
      ),
    ]);
  type LiveRow = {
    status: string;
    day_index: number;
    slot_kind: string;
    slot_round: number | null;
    slot_break_index: number | null;
    final_slots: { matchId: string; idx: number }[];
    play_seconds: number;
    slot_seconds: number;
    paused_seconds: number;
    launched: unknown[];
    started_at: Date;
  };
  const liveRow = (s: Seeded) =>
    one<LiveRow>("select * from live_state where tournament_id = $1", [s.id]);
  const launchedAt = (matchId: string) =>
    db.query<{ idx: number; launched_at: Date | null }>(
      "select idx, launched_at from final_periods where match_id = $1 order by idx",
      [matchId],
    );

  it("période 1 de deux demi-finales (6 et 8 min) : créneau de 480 s, launched_at posé, retard et créneaux lancés intacts", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4));
    const [semi, semi2] = await matches(s);
    await compose(semi.id, [6, 6]);
    await compose(semi2.id, [8, 6]);
    const from = "2030-06-20T07:00:00Z";
    await db.query(
      "insert into day_delays (tournament_id, day_index, seconds, from_start) values ($1, 1, 300, $2)",
      [s.id, from],
    );
    const delaysBefore = await db.query(
      "select * from day_delays where tournament_id = $1",
      [s.id],
    );

    await launch(table, s, [
      { matchId: semi.id, idx: 0 },
      { matchId: semi2.id, idx: 0 },
    ]);
    const st = await liveRow(s);
    expect(st).toMatchObject({
      status: "running",
      day_index: 1,
      slot_kind: "final",
      slot_round: null,
      slot_break_index: null,
      final_slots: [
        { matchId: semi.id, idx: 0 },
        { matchId: semi2.id, idx: 0 },
      ],
      play_seconds: 480,
      slot_seconds: 480,
      paused_seconds: 0,
      launched: [],
    });
    expect(Math.abs(st.started_at.getTime() - Date.now())).toBeLessThan(2000);
    for (const id of [semi.id, semi2.id]) {
      const ps = await launchedAt(id);
      expect(ps[0].launched_at).not.toBeNull();
      expect(ps[1].launched_at).toBeNull();
    }
    expect(
      await db.query("select * from day_delays where tournament_id = $1", [
        s.id,
      ]),
    ).toEqual(delaysBefore);

    // public_live : créneau « final », périodes lancées.
    const pub = (
      await callAs<{
        p: {
          state: {
            slot: unknown;
            finalSlots: unknown;
            slotSeconds: number;
          };
        };
      }>(null, "select public.public_live($1) p", [s.slug])
    )[0].p;
    expect(pub.state).toMatchObject({
      slot: { dayIndex: 1, kind: "final", round: null, breakIndex: null },
      finalSlots: [
        { matchId: semi.id, idx: 0 },
        { matchId: semi2.id, idx: 0 },
      ],
      slotSeconds: 480,
    });

    // Pause, reprise, arrêt : fonctions du module 4b telles quelles.
    await callAs(table, "select public.live_pause($1)", [s.id]);
    expect((await liveRow(s)).status).toBe("paused");
    await callAs(table, "select public.live_resume($1)", [s.id]);
    expect((await liveRow(s)).status).toBe("running");
    await callAs(table, "select public.live_stop($1)", [s.id]);
    expect((await liveRow(s)).status).toBe("over");

    // Période 1 saisie, puis période suivante d'une seule rencontre : remplace le créneau (6 min).
    await savePeriod(table, semi.id, 0, 1, 0);
    await launch(table, s, [{ matchId: semi.id, idx: 1 }]);
    expect(await liveRow(s)).toMatchObject({
      status: "running",
      final_slots: [{ matchId: semi.id, idx: 1 }],
      play_seconds: 360,
      slot_seconds: 360,
    });
  });

  it("période saisie, période qui n'est pas la prochaine, rencontre non prête ou terminée, autre tournoi, forme : LIVE_INVALID_SLOT", async () => {
    const s = await seed({ finals: { format: "semis", thirdPlace: true } });
    const other = await seed();
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4, { thirdPlace: true }));
    await qualify(f.manager54, other, other.a, plan("semis", 4));
    const [semi, semi2, fin] = await matches(s);
    const [otherSemi] = await matches(other);

    await launch(table, s, [{ matchId: semi.id, idx: 0 }]);
    const stateAfterFirst = await liveRow(s);
    // Période saisie sans lancement : la prochaine de semi2 devient la période 1.
    await savePeriod(table, semi2.id, 0, 1, 0);

    const bad: [string, unknown, number?][] = [
      ["saisie", [{ matchId: semi2.id, idx: 0 }]],
      ["déjà lancée, sans relance", [{ matchId: semi.id, idx: 0 }]],
      ["période 2 alors que la 1 est lancée sans saisie", [{ matchId: semi.id, idx: 1 }]],
      ["relance d'une période jamais lancée", [{ matchId: semi2.id, idx: 1, relaunch: true }]],
      ["relance en jeu (créneau en cours)", [{ matchId: semi.id, idx: 0, relaunch: true }]],
      ["relance non booléenne", [{ matchId: semi2.id, idx: 1, relaunch: "true" }]],
      ["saute une période", [{ matchId: semi2.id, idx: 2 }]],
      ["période inexistante", [{ matchId: semi.id, idx: 9 }]],
      ["non prête (finale)", [{ matchId: fin.id, idx: 0 }]],
      ["autre tournoi", [{ matchId: otherSemi.id, idx: 0 }]],
      ["rencontre inconnue", [{ matchId: crypto.randomUUID(), idx: 0 }]],
      [
        "doublon",
        [
          { matchId: semi2.id, idx: 1 },
          { matchId: semi2.id, idx: 1 },
        ],
      ],
      [
        "un couple valide, un invalide",
        [
          { matchId: semi2.id, idx: 1 },
          { matchId: fin.id, idx: 0 },
        ],
      ],
      ["vide", []],
      ["objet", { matchId: semi2.id, idx: 1 }],
      ["identifiant invalide", [{ matchId: "x", idx: 1 }]],
      ["indice texte", [{ matchId: semi2.id, idx: "1" }]],
      ["jour inconnu", [{ matchId: semi2.id, idx: 1 }], 7],
    ];
    for (const [label, slots, day] of bad) {
      try {
        await expectRaise(launch(table, s, slots, day), "LIVE_INVALID_SLOT");
      } catch (e) {
        throw new Error(`${label} : ${(e as Error).message}`);
      }
    }
    // Rien n'a changé : créneau en cours et périodes de semi2.
    expect(await liveRow(s)).toEqual(stateAfterFirst);
    expect((await launchedAt(semi2.id)).map((p) => p.launched_at)).toEqual([
      null,
      null,
    ]);

    // Rencontre terminée (forfait) : plus rien à lancer.
    await callAs(table, FORFEIT, [semi2.id, s.a[1], null]);
    await expectRaise(
      launch(table, s, [{ matchId: semi2.id, idx: 1 }]),
      "LIVE_INVALID_SLOT",
    );
  });

  it("relance (relaunch: true) d'une période lancée non saisie : refusée en jeu (en cours ou en pause), acceptée arrêtée ou écoulée ; retard intact", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await qualify(table, s, s.a, plan("semis", 4));
    const [semi, semi2] = await matches(s);
    await db.query(
      "insert into day_delays (tournament_id, day_index, seconds, from_start) values ($1, 1, 120, '2030-06-20T07:00:00Z')",
      [s.id],
    );
    await launch(table, s, [
      { matchId: semi.id, idx: 0 },
      { matchId: semi2.id, idx: 0 },
    ]);
    const running = await liveRow(s);
    const first = (await launchedAt(semi.id))[0].launched_at!;

    // Double envoi / second onglet : lancement simple répété refusé ; relance en jeu refusée.
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 0 }]), "LIVE_INVALID_SLOT");
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 0, relaunch: true }]), "LIVE_INVALID_SLOT");
    await callAs(table, "select public.live_pause($1)", [s.id]);
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 0, relaunch: true }]), "LIVE_INVALID_SLOT");
    await callAs(table, "select public.live_resume($1)", [s.id]);
    expect((await launchedAt(semi.id))[0].launched_at).toEqual(first);
    expect((await liveRow(s)).started_at).toEqual(running.started_at);
    // La reprise ajoute la pause au retard du jour (module 4b) ; les lancements, jamais.
    const delaysBefore = await db.query("select * from day_delays where tournament_id = $1", [s.id]);

    // Arrêtée : relance sans drapeau refusée, avec drapeau acceptée.
    await callAs(table, "select public.live_stop($1)", [s.id]);
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 0 }]), "LIVE_INVALID_SLOT");
    await new Promise((r) => setTimeout(r, 20));
    await launch(table, s, [{ matchId: semi.id, idx: 0, relaunch: true }]);
    const again = await launchedAt(semi.id);
    expect(again[0].launched_at!.getTime()).toBeGreaterThan(first.getTime());
    expect(again[1].launched_at).toBeNull();
    expect(await liveRow(s)).toMatchObject({
      status: "running",
      final_slots: [{ matchId: semi.id, idx: 0 }],
      paused_seconds: 0,
      play_seconds: 360,
    });
    expect(await db.query("select * from day_delays where tournament_id = $1", [s.id])).toEqual(delaysBefore);

    // Temps écoulé (statut encore « running ») : relance acceptée sans arrêt.
    await db.query("update live_state set started_at = now() - interval '7 minutes' where tournament_id = $1", [s.id]);
    await launch(table, s, [{ matchId: semi.id, idx: 0, relaunch: true }]);
    // semi2, période 1 lancée hors du créneau en cours : relançable.
    await launch(table, s, [{ matchId: semi2.id, idx: 0, relaunch: true }]);

    // Période saisie : plus relançable ; la suivante se lance (sans relance).
    await callAs(table, "select public.live_stop($1)", [s.id]);
    await savePeriod(table, semi.id, 0, 1, 0);
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 0, relaunch: true }]), "LIVE_INVALID_SLOT");
    await expectRaise(launch(table, s, [{ matchId: semi.id, idx: 1, relaunch: true }]), "LIVE_INVALID_SLOT");
    await launch(table, s, [{ matchId: semi.id, idx: 1 }]);
    expect((await launchedAt(semi.id))[1].launched_at).not.toBeNull();
    expect(await db.query("select * from day_delays where tournament_id = $1", [s.id])).toEqual(delaysBefore);
  });

  it("deux rencontres qui partagent une équipe (poule finale) : jamais lancées ensemble", async () => {
    const s = await seed({ nA: 3, finals: { format: "final_pool", qualifiers: 3 } });
    await qualify(f.manager54, s, s.a, plan("final_pool", 3));
    const [m0, m1] = await matches(s);
    expect([m0.team_a, m0.team_b, m1.team_a, m1.team_b].filter((t) => t === m0.team_a || t === m0.team_b).length).toBe(3);
    await expectRaise(
      launch(f.manager54, s, [
        { matchId: m0.id, idx: 0 },
        { matchId: m1.id, idx: 0 },
      ]),
      "LIVE_INVALID_SLOT",
    );
    expect((await launchedAt(m0.id))[0].launched_at).toBeNull();
    await launch(f.manager54, s, [{ matchId: m0.id, idx: 0 }]);
    await launch(f.manager54, s, [{ matchId: m1.id, idx: 0 }]);
  });

  it("droits : table, chargé ; scorer, accueil, autre comité, anonyme refusés ; tournoi non en cours : RESULTS_CLOSED", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi, semi2] = await matches(s);
    for (const ko of [
      await staff(s, "scorer", [s.w1]),
      await staff(s, "reception"),
      f.manager57,
    ])
      await expectRaise(
        launch(ko, s, [{ matchId: semi.id, idx: 0 }]),
        "FORBIDDEN",
      );
    await expectDenied(launch(null, s, [{ matchId: semi.id, idx: 0 }]));
    await launch(await staff(s, "full"), s, [{ matchId: semi.id, idx: 0 }]);
    await launch(f.manager54, s, [{ matchId: semi2.id, idx: 0 }]);
    await db.query(
      "update tournaments set status = 'finished' where id = $1",
      [s.id],
    );
    await expectRaise(
      launch(f.manager54, s, [{ matchId: semi.id, idx: 1 }]),
      "RESULTS_CLOSED",
    );
  });

  it("contrainte : un créneau « final » a des périodes, un tour ou un bloc n'en a pas", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    const [semi] = await matches(s);
    await launch(f.manager54, s, [{ matchId: semi.id, idx: 0 }]);
    await expect(
      db.query(
        "update live_state set slot_kind = 'round', slot_round = 1 where tournament_id = $1",
        [s.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db.query(
        "update live_state set final_slots = '[]' where tournament_id = $1",
        [s.id],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("écran « finals » et bloc « Phase finale »", () => {
  it("set_screen(…, 'finals', null) accepté ; public_live le renvoie", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    await callAs(table, "select public.set_screen($1, 'finals', null)", [
      s.id,
    ]);
    expect(
      await one(
        "select screen_mode, announcement from live_state where tournament_id = $1",
        [s.id],
      ),
    ).toEqual({ screen_mode: "finals", announcement: null });
    const pub = (
      await callAs<{ p: { screen: unknown; state: { finalSlots: unknown } } }>(
        null,
        "select public.public_live($1) p",
        [s.slug],
      )
    )[0].p;
    expect(pub.screen).toEqual({ mode: "finals", announcement: null });
    expect(pub.state.finalSlots).toEqual([]);
  });

  it("save_schedule avec un bloc « finals » : accepté, sans rencontre", async () => {
    const s = await seed();
    const rev = (
      await one<{ revision: number }>(
        "select revision from schedules where tournament_id = $1",
        [s.id],
      )
    ).revision;
    const draft: ScheduleDraft = {
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
      roundMinutes: 10,
      days: [
        {
          dayIndex: 1,
          date: "2030-06-20",
          startTime: "09:00",
          targetEndTime: null,
          roundCount: 2,
          categoryIds: null,
        },
      ],
      breaks: [
        {
          dayIndex: 1,
          afterRound: 2,
          kind: "finals",
          label: "Phase finale",
          minutes: 60,
          sortOrder: 0,
        },
      ],
      matches: [],
    };
    await callAs(f.manager54, "select public.save_schedule($1, $2, $3)", [
      s.id,
      rev,
      JSON.stringify(draft),
    ]);
    expect(
      await db.query(
        "select kind, label, minutes from schedule_breaks where tournament_id = $1",
        [s.id],
      ),
    ).toEqual([{ kind: "finals", label: "Phase finale", minutes: 60 }]);
    expect(
      await db.query("select 1 from matches where tournament_id = $1", [s.id]),
    ).toHaveLength(0);
  });
});

describe("signal temps réel", () => {
  const FAKE_SEND = `
    create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language sql as $$
      insert into ufolep_finals_test.calls (topic) values (topic);
    $$;`;
  const SEND = "realtime.send(jsonb,text,text,boolean)";
  let schemaExisted = false;
  let originalSend: string | null = null;
  beforeAll(async () => {
    schemaExisted = (
      await one<{ x: boolean }>(
        "select to_regnamespace('realtime') is not null x",
      )
    ).x;
    originalSend = (
      await one<{ def: string | null }>(
        "select case when to_regprocedure($1) is not null then pg_get_functiondef(to_regprocedure($1)) end def",
        [SEND],
      )
    ).def;
    await db.query(`
      create schema if not exists realtime;
      create schema ufolep_finals_test;
      create table ufolep_finals_test.calls (id serial primary key, topic text);`);
    await db.query(FAKE_SEND);
  });
  afterAll(async () => {
    if (originalSend) await db.query(originalSend);
    else await db.query(`drop function if exists ${SEND}`);
    if (!schemaExisted) await db.query("drop schema if exists realtime");
    await db.query("drop schema if exists ufolep_finals_test cascade");
  });
  const count = async (s: Seeded) =>
    (
      await db.query(
        "select 1 from ufolep_finals_test.calls where topic = $1",
        [`tournament:${s.id}`],
      )
    ).length;

  it("un signal par écriture de phase finale (un seul par transaction)", async () => {
    const s = await seed();
    await qualify(f.manager54, s, s.a, plan("semis", 4));
    expect(await count(s)).toBe(1);
    const [semi] = await matches(s);
    const steps: [string, () => Promise<unknown>][] = [
      [
        "composition",
        () =>
          callAs(f.manager54, "select public.final_set_periods($1, $2)", [
            semi.id,
            JSON.stringify([
              { label: "A", minutes: 3, mode: "score", workshopId: null },
            ]),
          ]),
      ],
      [
        "lancement de période",
        () =>
          callAs(f.manager54, "select public.live_launch_final($1, 1, $2)", [
            s.id,
            JSON.stringify([{ matchId: semi.id, idx: 0 }]),
          ]),
      ],
      ["période", () => savePeriod(f.manager54, semi.id, 0, 2, 1)],
      ["fin", () => finish(f.manager54, semi.id)],
      [
        "correction",
        () => savePeriod(f.manager54, semi.id, 0, 3, 1, null, "x"),
      ],
      [
        "réouverture",
        () => callAs(f.manager54, "select public.final_reopen($1, $2)", [semi.id, "x"]),
      ],
    ];
    for (const [label, step] of steps) {
      const before = await count(s);
      await step();
      expect((await count(s)) - before, label).toBe(1);
    }
  });
});

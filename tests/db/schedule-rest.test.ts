import { beforeAll, describe, expect, it } from "vitest";
import { teamAbsences } from "@/domain/schedule/rest";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import { schedulePayload } from "@/lib/schedule/build";
import type { PlannedMatch, ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectRaise } from "./harness";

// Recalcul de la suite du planning : save_schedule_rest, premier tour recalculable côté
// serveur et premier tour des équipes ajoutées (migration 20261224001300_schedule_rest.sql).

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
  w1: string;
  w2: string;
  w3: string;
  wr: string; // rupture « duels »
  wf: string; // rupture « libre »
  t: string[]; // t[1..4] (catégorie A)
  b: string[]; // b[1..2] (catégorie B)
  draft: ScheduleDraft;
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

const rot = (round: number, workshopId: string, categoryId: string, a: string, b: string): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId,
  groupId: categoryId,
  teams: [
    { teamId: a, position: 1 },
    { teamId: b, position: 2 },
  ],
});

/**
 * Tournoi de 8 tours (10 min).
 * - `bDoneAt4` : la catégorie B ne joue que les tours 1 à 4, et joue aussi la rupture
 *   « duels » (bloc 1).
 * - Un jour (défaut) : catégorie A (t1..t4, ateliers w1 et w2), catégorie B (b1, b2, atelier
 *   w3) ; bloc libre après le tour 4 (bloc 0), rupture « duels » après le tour 6 (bloc 1).
 * - Deux jours (`twoDays`, scénario category_per_day) : A joue le jour 1 (tours 1 à 4), B le
 *   jour 2 (tours 5 à 8), sans bloc.
 * Planning enregistré et publié ; statut final `status` (in_progress par défaut).
 */
async function seed(opts: { status?: string; twoDays?: boolean; bDoneAt4?: boolean } = {}): Promise<Seeded> {
  const slug = `sr-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi suite', 'rdv', '2030-06-20', '2030-06-21', '{}', '{"mode":"final"}',
       'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug],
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
  const w3 = await ws(f.classicActivity, "Hand", '{"type":"versus"}', true);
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
  const teams = ["", await team(catA, 1), await team(catA, 2), await team(catA, 3), await team(catA, 4)];
  const bs = ["", await team(catB, 11), await team(catB, 12)];
  const matches: PlannedMatch[] = [];
  const pairsA = [
    [1, 2, 3, 4],
    [1, 3, 2, 4],
    [1, 4, 2, 3],
  ];
  for (let r = 1; r <= 8; r++) {
    if (!opts.twoDays || r <= 4) {
      const [a, b, c, d] = pairsA[(r - 1) % 3];
      matches.push(rot(r, w1, catA, teams[a], teams[b]), rot(r, w2, catA, teams[c], teams[d]));
    }
    if (opts.bDoneAt4 ? r <= 4 : !opts.twoDays || r > 4) matches.push(rot(r, w3, catB, bs[1], bs[2]));
  }
  const draft: ScheduleDraft = opts.twoDays
    ? {
        settings: { scenario: "category_per_day", oddTeamMode: "bye", seed: 1 },
        roundMinutes: 10,
        days: [
          { dayIndex: 1, date: "2030-06-20", startTime: "09:00", targetEndTime: null, roundCount: 4, categoryIds: [catA] },
          { dayIndex: 2, date: "2030-06-21", startTime: "09:00", targetEndTime: null, roundCount: 4, categoryIds: [catB] },
        ],
        breaks: [],
        matches,
      }
    : {
        settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
        roundMinutes: 10,
        days: [{ dayIndex: 1, date: "2030-06-20", startTime: "09:00", targetEndTime: null, roundCount: 8, categoryIds: null }],
        breaks: [
          { dayIndex: 1, afterRound: 4, kind: "rupture", label: "Libre", minutes: 20, workshopId: wf, ruptureFormat: "free", sortOrder: 0 },
          { dayIndex: 1, afterRound: 6, kind: "rupture", label: "Duels", minutes: 20, workshopId: wr, ruptureFormat: "duels", sortOrder: 1 },
        ],
        matches: [
          ...matches,
          {
            phase: "rupture",
            breakIndex: 1,
            workshopId: wr,
            groupId: catA,
            teams: [
              { teamId: teams[1], position: 1 },
              { teamId: teams[4], position: 2 },
            ],
          },
          ...(opts.bDoneAt4
            ? [
                {
                  phase: "rupture" as const,
                  breakIndex: 1,
                  workshopId: wr,
                  groupId: catB,
                  teams: [
                    { teamId: bs[1], position: 1 },
                    { teamId: bs[2], position: 2 },
                  ],
                },
              ]
            : []),
        ],
      };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(schedulePayload(draft))]);
  const s: Seeded = { id: t.id, slug, catA, catB, w1, w2, w3, wr, wf, t: teams, b: bs, draft };
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [t.id, JSON.stringify(await snapshotOf(s, draft))]);
  if ((opts.status ?? "in_progress") === "in_progress")
    await db.query("update tournaments set status = 'in_progress' where id = $1", [t.id]);
  else await db.query("update tournaments set status = $2 where id = $1", [t.id, opts.status]);
  return s;
}

/** Instantané comme le navigateur le construit (équipes à jour, `fromRound` éventuel). */
async function snapshotOf(s: Seeded, draft: ScheduleDraft, fromRound: Record<string, number> = {}) {
  const teams = await db.query<{ id: string; number: number; name: string; category_id: string; status: string }>(
    "select id, number, name, category_id, status from teams where tournament_id = $1",
    [s.id],
  );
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
  return buildSnapshot(draft, {
    tournament: { id: s.id, name: "Tournoi suite", slug: s.slug, startsOn: "2030-06-20", endsOn: "2030-06-21" },
    teams: teams.map((t) => ({
      id: t.id,
      number: t.number,
      name: t.name,
      categoryId: t.category_id,
      groupId: t.category_id,
      status: t.status,
      ...(fromRound[t.id] !== undefined && { fromRound: fromRound[t.id] }),
    })),
    workshops: [
      wref(s.w1, "Foot", true, false),
      wref(s.w2, "Basket", true, false),
      wref(s.w3, "Hand", true, false),
      wref(s.wr, "Duels", false, true),
      wref(s.wf, "Libre", false, true),
    ],
    categories: [
      { id: s.catA, label: "11-14 ans" },
      { id: s.catB, label: "15-17 ans" },
    ],
    groups: [],
    generatedAt: new Date().toISOString(),
  });
}

/** Créneaux lancés (live_state.launched), chrono arrêté. */
async function launch(s: Seeded, slots: { dayIndex?: number; kind?: string; round?: number | null; breakIndex?: number | null }[]) {
  const launched = slots.map((x) => ({
    dayIndex: x.dayIndex ?? 1,
    kind: x.kind ?? "round",
    round: x.round ?? null,
    breakIndex: x.breakIndex ?? null,
  }));
  await db.query(
    `insert into live_state (tournament_id, launched) values ($1, $2)
     on conflict (tournament_id) do update set launched = excluded.launched`,
    [s.id, JSON.stringify(launched)],
  );
}
const launchRounds = (s: Seeded, ...rounds: number[]) => launch(s, rounds.map((round) => ({ round })));

/** Équipe inscrite sur place, présente. */
async function addTeam(s: Seeded, categoryId: string, n: number): Promise<string> {
  return (
    await one<{ id: string }>(
      `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
       values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'present', 'onsite') returning id`,
      [s.id, categoryId, n, `Équipe ${n} ${crypto.randomUUID().slice(0, 6)}`],
    )
  ).id;
}

/** Suite à partir du tour 5 : t4 forfait, t5 ajoutée ; B inchangée ; rupture « duels » (bloc 1) reconstruite. */
function restMatches(s: Seeded, t5: string): PlannedMatch[] {
  const [t1, t2, t3] = [s.t[1], s.t[2], s.t[3]];
  const pairs = [
    [t1, t2, t3, t5],
    [t1, t3, t2, t5],
    [t1, t5, t2, t3],
    [t1, t2, t3, t5],
  ];
  const out: PlannedMatch[] = [];
  for (let r = 5; r <= 8; r++) {
    const [a, b, c, d] = pairs[r - 5];
    out.push(rot(r, s.w1, s.catA, a, b), rot(r, s.w2, s.catA, c, d), rot(r, s.w3, s.catB, s.b[1], s.b[2]));
  }
  out.push({
    phase: "rupture",
    breakIndex: 1,
    workshopId: s.wr,
    groupId: s.catA,
    teams: [
      { teamId: t1, position: 1 },
      { teamId: t5, position: 2 },
    ],
  });
  return out;
}

const payload = (s: Seeded, matches: PlannedMatch[]) => JSON.stringify(schedulePayload({ ...s.draft, matches }));

const REST = "select public.save_schedule_rest($1, $2, $3, $4, $5) v";
const saveRest = async (
  userId: string,
  s: Seeded,
  expected: number,
  fromRound: number,
  matches: PlannedMatch[],
  snapshot: unknown,
) =>
  (
    await callAs<{ v: number }>(userId, REST, [
      s.id,
      expected,
      fromRound,
      payload(s, matches),
      snapshot === null ? null : JSON.stringify(snapshot),
    ])
  )[0].v;

const matchIds = async (s: Seeded, where: string) =>
  (await db.query<{ id: string }>(`select id from matches where tournament_id = $1 and ${where} order by id`, [s.id])).map(
    (r) => r.id,
  );

const scheduleRow = (s: Seeded) =>
  one<{ revision: number; status: string; published_version: number; published_revision: number; published_snapshot: { generatedAt: string } }>(
    "select revision, status, published_version, published_revision, published_snapshot from schedules where tournament_id = $1",
    [s.id],
  );

/** Situation du scénario principal : tours 1 à 4 lancés, t5 ajoutée (présente), t4 forfait. */
async function midTournament(s: Seeded): Promise<string> {
  await launchRounds(s, 1, 2, 3, 4);
  const t5 = await addTeam(s, s.catA, 5);
  await db.query("update teams set status = 'forfeit' where id = $1", [s.t[4]]);
  return t5;
}

async function restSnapshot(s: Seeded, t5: string, fromRound: number) {
  const frozen = s.draft.matches.filter((m) => m.phase === "rotation" && (m.round ?? 0) < fromRound);
  return snapshotOf(s, { ...s.draft, matches: [...frozen, ...restMatches(s, t5)] }, { [t5]: fromRound });
}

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

describe("premier tour recalculable côté serveur (mêmes cas que firstRecalculableRound)", () => {
  const first = async (s: Seeded) =>
    (await one<{ r: number | null }>("select public._first_recalculable_round($1) r", [s.id])).r;

  it("vaut 1 quand rien n'est figé", async () => {
    expect(await first(await seed())).toBe(1);
  });

  it("suit les tours lancés", async () => {
    const s = await seed();
    await launchRounds(s, 1, 2, 3, 4);
    expect(await first(s)).toBe(5);
  });

  it("garde figé un tour lancé puis arrêté, sans résultat", async () => {
    const s = await seed();
    await launchRounds(s, 4);
    expect(await first(s)).toBe(5);
  });

  it("fige tout ce qui précède un résultat", async () => {
    const s = await seed();
    await db.query("update matches set result_locked = true where tournament_id = $1 and round = 6 and workshop_id = $2", [
      s.id,
      s.w1,
    ]);
    expect(await first(s)).toBe(7);
  });

  it("renvoie null quand tous les tours sont lancés", async () => {
    const s = await seed();
    await launchRounds(s, 1, 2, 3, 4, 5, 6, 7, 8);
    expect(await first(s)).toBeNull();
  });

  it("ignore les blocs et les phases finales lancés, et les résultats de rupture", async () => {
    const s = await seed();
    await launch(s, [{ kind: "break", breakIndex: 0 }, { kind: "final" }]);
    await db.query("update matches set result_locked = true where tournament_id = $1 and phase = 'rupture'", [s.id]);
    expect(await first(s)).toBe(1);
  });

  it("numérote les tours sur plusieurs jours", async () => {
    const s = await seed({ twoDays: true });
    await launch(s, [1, 2, 3, 4].map((round) => ({ dayIndex: 1, round })));
    expect(await first(s)).toBe(5);
  });

  it("blocs figés : lancés, avec un résultat ou au format libre", async () => {
    const s = await seed();
    const frozen = async () =>
      (await one<{ r: number[] }>("select public._frozen_break_indexes($1) r", [s.id])).r;
    expect(await frozen()).toEqual([0]);
    await launch(s, [{ round: 4 }, { kind: "break", breakIndex: 1 }]);
    expect(await frozen()).toEqual([0, 1]);
    await launch(s, []);
    await db.query("update matches set result_locked = true where tournament_id = $1 and phase = 'rupture'", [s.id]);
    expect(await frozen()).toEqual([0, 1]);
  });
});

describe("save_schedule_rest : réussite pendant le tournoi", () => {
  it("remplace les tours 5 à 8, garde les tours figés et le bloc libre, publie dans la même opération", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    // Bloc libre : la table y place l'équipe ajoutée (jamais planifiée) et une autre, puis saisit.
    const freeBreak = (
      await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1 and workshop_id = $2", [s.id, s.wf])
    ).id;
    const free = (
      await callAs<{ id: string }>(f.manager54, "select public.create_free_match($1, $2, $3, $4) id", [
        s.id,
        freeBreak,
        s.wf,
        [s.t[1], t5],
      ])
    )[0].id;
    await callAs(f.manager54, "select public.save_match_result($1, 0, $2, null)", [
      free,
      JSON.stringify([
        { teamId: s.t[1], winner: true, points: 3, outcome: "win" },
        { teamId: t5, winner: false, points: 0, outcome: "none" },
      ]),
    ]);
    // Forfait déclaré d'avance sur une rencontre future d'une équipe toujours présente.
    const future = await one<{ match_id: string }>(
      `select mt.match_id from match_teams mt join matches m on m.id = mt.match_id
       where m.tournament_id = $1 and m.round = 7 and mt.team_id = $2`,
      [s.id, s.t[2]],
    );
    await db.query("insert into match_forfeits (match_id, team_id) values ($1, $2)", [future.match_id, s.t[2]]);

    const frozenBefore = await matchIds(s, "phase = 'rotation' and round < 5");
    const before = await scheduleRow(s);
    const snapshot = await restSnapshot(s, t5, 5);
    const revision = await saveRest(f.manager54, s, before.revision, 5, restMatches(s, t5), snapshot);

    expect(revision).toBe(before.revision + 1);
    expect(await matchIds(s, "phase = 'rotation' and round < 5")).toEqual(frozenBefore);
    expect(frozenBefore).toHaveLength(12);
    // Tours 5 à 8 : nouvelles rencontres, sans l'équipe forfait.
    const rest = await db.query<{ round: number; team_id: string }>(
      `select m.round, mt.team_id from matches m join match_teams mt on mt.match_id = m.id
       where m.tournament_id = $1 and m.phase = 'rotation' and m.round >= 5`,
      [s.id],
    );
    expect(rest).toHaveLength(24);
    expect(rest.some((r) => r.team_id === s.t[4])).toBe(false);
    expect(rest.filter((r) => r.team_id === t5).map((r) => r.round).sort()).toEqual([5, 6, 7, 8]);
    // Rupture « duels » reconstruite ; bloc libre conservé avec son résultat.
    const ruptures = await db.query<{ id: string; workshop_id: string; teams: string[] }>(
      `select m.id, m.workshop_id, array_agg(mt.team_id order by mt.position) teams
       from matches m join match_teams mt on mt.match_id = m.id
       where m.tournament_id = $1 and m.phase = 'rupture' group by m.id, m.workshop_id order by m.workshop_id = $2`,
      [s.id, s.wf],
    );
    expect(ruptures.map((r) => [r.workshop_id, r.teams])).toEqual([
      [s.wr, [s.t[1], t5]],
      [s.wf, [s.t[1], t5]],
    ]);
    expect(ruptures[1].id).toBe(free);
    expect(await one("select version from match_results where match_id = $1", [free])).toEqual({ version: 1 });
    expect(await one<{ n: number }>("select count(*)::int n from match_forfeits where match_id = $1", [future.match_id])).toEqual({ n: 0 });
    // Premier tour de l'équipe ajoutée (présente seulement dans un bloc libre auparavant).
    const from = await db.query<{ id: string; schedule_from_round: number | null }>(
      "select id, schedule_from_round from teams where tournament_id = $1 and schedule_from_round is not null",
      [s.id],
    );
    expect(from).toEqual([{ id: t5, schedule_from_round: 5 }]);
    // Publication dans la même opération : la table reste ouverte.
    const after = await scheduleRow(s);
    expect(after).toMatchObject({
      revision: before.revision + 1,
      status: "published",
      published_version: before.published_version + 1,
      published_revision: before.revision + 1,
    });
    expect(after.published_snapshot.generatedAt).toBe(snapshot.generatedAt);
    expect(await one<{ open: boolean }>("select public._results_open($1) open", [s.id])).toEqual({ open: true });
    // Journal : identifiants et compteurs.
    const log = await one<{ actor_id: string; entity_id: string; details: Record<string, unknown> }>(
      "select actor_id, entity_id, details from audit_log where action = 'schedule.rest_saved' and entity_id = $1",
      [s.id],
    );
    expect(log).toEqual({
      actor_id: f.manager54,
      entity_id: s.id,
      details: {
        tournament_id: s.id,
        revision: before.revision + 1,
        from_round: 5,
        deleted: 13,
        inserted: 13,
        forfeits_dropped: 1,
        added_teams: 1,
        published_version: before.published_version + 1,
      },
    });
  });

  it("garde un premier tour plus petit déjà enregistré ; F = 1 efface tous les premiers tours", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    await db.query("update teams set schedule_from_round = 3 where id = $1", [t5]);
    const before = await scheduleRow(s);
    await saveRest(f.manager54, s, before.revision, 5, restMatches(s, t5), await restSnapshot(s, t5, 5));
    expect(await one("select schedule_from_round from teams where id = $1", [t5])).toEqual({ schedule_from_round: 3 });

    const p = await seed({ status: "registration_open" });
    await db.query("update teams set schedule_from_round = 4 where id = $1", [p.t[2]]);
    const rev = (await scheduleRow(p)).revision;
    const full = p.draft.matches;
    expect(await saveRest(f.manager54, p, rev, 1, full, null)).toBe(rev + 1);
    expect(await one<{ n: number }>("select count(*)::int n from teams where tournament_id = $1 and schedule_from_round is not null", [p.id])).toEqual({ n: 0 });
  });

  it("deux jours : les tours du jour 2 sont recalculés, ceux du jour 1 restent figés", async () => {
    const s = await seed({ twoDays: true });
    await launch(s, [1, 2, 3, 4].map((round) => ({ dayIndex: 1, round })));
    const b3 = await addTeam(s, s.catB, 13);
    const day1 = await matchIds(s, "round <= 4");
    const rest: PlannedMatch[] = [
      rot(5, s.w1, s.catB, s.b[1], s.b[2]),
      rot(6, s.w1, s.catB, s.b[1], b3),
      rot(7, s.w1, s.catB, s.b[2], b3),
      rot(8, s.w1, s.catB, s.b[1], s.b[2]),
    ];
    const draft = { ...s.draft, matches: [...s.draft.matches.filter((m) => (m.round ?? 0) <= 4), ...rest] };
    const rev = (await scheduleRow(s)).revision;
    await expectRaise(saveRest(f.manager54, s, rev, 4, rest, await snapshotOf(s, draft, { [b3]: 4 })), "SCHEDULE_ROUND_STARTED");
    await saveRest(f.manager54, s, rev, 5, rest, await snapshotOf(s, draft, { [b3]: 5 }));
    expect(await matchIds(s, "round <= 4")).toEqual(day1);
    expect(await one("select schedule_from_round from teams where id = $1", [b3])).toEqual({ schedule_from_round: 5 });
    // Catégorie du jour : A ne joue pas le jour 2.
    await expectRaise(
      saveRest(f.manager54, s, rev + 1, 5, [...rest.slice(1), rot(5, s.w1, s.catA, s.t[1], s.t[2])], await snapshotOf(s, draft)),
      "SCHEDULE_CATEGORY_MIX",
    );
  });
});

describe("save_schedule_rest : refus", () => {
  it("tour de départ déjà commencé, résultat saisi pendant le calcul : rien n'est écrit", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    await expectRaise(saveRest(f.manager54, s, rev, 4, restMatches(s, t5), await restSnapshot(s, t5, 4)), "SCHEDULE_ROUND_STARTED");

    await db.query("update matches set result_locked = true where tournament_id = $1 and round = 6 and workshop_id = $2", [
      s.id,
      s.w3,
    ]);
    const ids = await matchIds(s, "true");
    const before = await scheduleRow(s);
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), await restSnapshot(s, t5, 5)), "SCHEDULE_ROUND_STARTED");
    expect(await matchIds(s, "true")).toEqual(ids);
    expect(await scheduleRow(s)).toEqual(before);
    expect(await one("select schedule_from_round from teams where id = $1", [t5])).toEqual({ schedule_from_round: null });
  });

  it("mauvaise révision, rencontre d'un tour figé, équipe forfait, atelier fermé", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    const rest = restMatches(s, t5);
    await expectRaise(saveRest(f.manager54, s, rev - 1, 5, rest, snap), "SCHEDULE_STALE");
    await expectRaise(
      saveRest(f.manager54, s, rev, 5, [...rest, rot(3, s.w3, s.catA, s.t[1], s.t[2])], snap),
      "SCHEDULE_INVALID",
    );
    // Rupture du bloc libre (figé) fournie.
    await expectRaise(
      saveRest(f.manager54, s, rev, 5, [
        ...rest,
        { phase: "rupture", breakIndex: 0, workshopId: s.wf, groupId: s.catA, teams: [{ teamId: s.t[2], position: 1 }] },
      ], snap),
      "SCHEDULE_INVALID",
    );
    const withForfeit = rest.map((m) => (m.round === 6 && m.workshopId === s.w1 ? rot(6, s.w1, s.catA, s.t[1], s.t[4]) : m));
    await expectRaise(saveRest(f.manager54, s, rev, 5, withForfeit, snap), "SCHEDULE_INVALID");
    await db.query("update workshops set closed_at = now() where id = $1", [s.w2]);
    await expectRaise(saveRest(f.manager54, s, rev, 5, rest, snap), "SCHEDULE_INVALID");
    expect((await scheduleRow(s)).revision).toBe(rev);
  });

  it("catégorie qualifiée : rencontre fournie ou supprimée", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [s.id, s.catB, [s.b[1], s.b[2]]],
    );
    // Fournie (et remplaçant les siennes).
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), snap), "CATEGORY_QUALIFIED");
    // Supprimée (absente de la charge utile).
    const noB = restMatches(s, t5).filter((m) => m.groupId !== s.catB);
    await expectRaise(saveRest(f.manager54, s, rev, 5, noB, snap), "CATEGORY_QUALIFIED");
  });

  it("catégorie qualifiée dans un bloc de rupture pas commencé : bloc figé, rencontre fournie refusée", async () => {
    const s = await seed({ bDoneAt4: true });
    const t5 = await midTournament(s);
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [s.id, s.catB, [s.b[1], s.b[2]]],
    );
    expect((await one<{ r: number[] }>("select public._frozen_break_indexes($1) r", [s.id])).r).toEqual([0, 1]);
    const rest = restMatches(s, t5).filter((m) => m.groupId !== s.catB && m.phase === "rotation");
    const block = await matchIds(s, "phase = 'rupture'");
    expect(block).toHaveLength(2);
    const rev = (await scheduleRow(s)).revision;
    const frozen = s.draft.matches.filter((m) => m.phase === "rupture" || (m.round ?? 0) < 5);
    const snap = await snapshotOf(s, { ...s.draft, matches: [...frozen, ...rest] }, { [t5]: 5 });
    // Rencontre fournie dans le bloc figé.
    const withBlock = restMatches(s, t5).filter((m) => m.groupId !== s.catB);
    await expectRaise(saveRest(f.manager54, s, rev, 5, withBlock, snap), "SCHEDULE_INVALID");
    expect((await scheduleRow(s)).revision).toBe(rev);
    // Sans elle : le recalcul réussit, le bloc est inchangé.
    expect(await saveRest(f.manager54, s, rev, 5, rest, snap)).toBe(rev + 1);
    expect(await matchIds(s, "phase = 'rupture'")).toEqual(block);
    expect(
      await db.query(
        `select m.category_id, array_agg(mt.team_id order by mt.position) teams
         from matches m join match_teams mt on mt.match_id = m.id
         where m.tournament_id = $1 and m.phase = 'rupture' group by m.id, m.category_id order by m.category_id = $2`,
        [s.id, s.catB],
      ),
    ).toEqual([
      { category_id: s.catA, teams: [s.t[1], s.t[4]] },
      { category_id: s.catB, teams: [s.b[1], s.b[2]] },
    ]);
  });

  it("tous les tours lancés : rien à recalculer", async () => {
    const s = await seed();
    await launchRounds(s, 1, 2, 3, 4, 5, 6, 7, 8);
    const rev = (await scheduleRow(s)).revision;
    await expectRaise(saveRest(f.manager54, s, rev, 8, [], null), "SCHEDULE_NOTHING_TO_RECALCULATE");
  });

  it("utilisateur qui n'est pas chargé du tournoi", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    await expectRaise(saveRest(f.manager57, s, rev, 5, restMatches(s, t5), snap), "FORBIDDEN");
    await expectRaise(saveRest(await createUser(), s, rev, 5, restMatches(s, t5), snap), "FORBIDDEN");
  });

  it("instantané : mêmes contrôles que publish_schedule", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), { ...snap, extra: 1 }), "SCHEDULE_INVALID");
    const stranger = (await seed()).t[1];
    await expectRaise(
      saveRest(f.manager54, s, rev, 5, restMatches(s, t5), { ...snap, teams: [...snap.teams, { teamId: stranger }] }),
      "SCHEDULE_INVALID",
    );
  });
});

describe("save_schedule_rest : avant le tournoi", () => {
  it("sans instantané : le planning repasse en brouillon", async () => {
    const s = await seed({ status: "registration_open" });
    const t5 = await addTeam(s, s.catA, 5);
    const before = await scheduleRow(s);
    const all = [...s.draft.matches.filter((m) => m.phase === "rotation" && (m.round ?? 0) < 5), ...restMatches(s, t5)];
    // Tout est recalculé (F = 1) : aucune équipe n'a de premier tour.
    expect(await saveRest(f.manager54, s, before.revision, 1, all, null)).toBe(before.revision + 1);
    const after = await scheduleRow(s);
    expect(after).toMatchObject({
      revision: before.revision + 1,
      status: "draft",
      published_version: before.published_version,
      published_revision: before.published_revision,
    });
    expect(after.published_snapshot).toEqual(before.published_snapshot);
    expect(await one("select schedule_from_round from teams where id = $1", [t5])).toEqual({ schedule_from_round: null });
    // Bloc libre gardé (aucune rencontre), rupture « duels » remplacée.
    expect(await matchIds(s, "phase = 'rupture'")).toHaveLength(1);
  });
});

describe("save_schedule_rest : ateliers fermés, équipes parties, jeu commencé pendant le calcul", () => {
  const absences = async (s: Seeded) =>
    Object.fromEntries(
      (
        await db.query<{ id: string; schedule_absences: [number, number | null][] }>(
          "select id, schedule_absences from teams where tournament_id = $1 and schedule_absences <> '[]'",
          [s.id],
        )
      ).map((r) => [r.id, r.schedule_absences]),
    );

  it("atelier de rupture fermé : la suite sans les rencontres de son bloc est acceptée", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    await db.query("update workshops set closed_at = now() where id = $1", [s.wr]);
    const rev = (await scheduleRow(s)).revision;
    const frozen = await matchIds(s, "phase = 'rotation' and round < 5");
    const rest = restMatches(s, t5).filter((m) => m.phase === "rotation");
    const snap = await snapshotOf(s, { ...s.draft, matches: [...s.draft.matches.filter((m) => (m.round ?? 9) < 5), ...rest] }, { [t5]: 5 });
    // Avec la rupture du bloc : refusée (atelier fermé).
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), snap), "SCHEDULE_INVALID");
    expect(await saveRest(f.manager54, s, rev, 5, rest, snap)).toBe(rev + 1);
    expect(await matchIds(s, "phase = 'rotation' and round < 5")).toEqual(frozen);
    expect(await matchIds(s, "phase = 'rotation' and round >= 5")).toHaveLength(12);
    // Bloc « duels » vidé (atelier fermé), bloc libre intact (aucune rencontre).
    expect(await matchIds(s, "phase = 'rupture'")).toEqual([]);
  });

  it("équipe refusée après avoir joué des tours figés : la suite se publie quand même", async () => {
    const s = await seed();
    await launchRounds(s, 1, 2, 3, 4);
    const t5 = await addTeam(s, s.catA, 5);
    await db.query("update teams set status = 'rejected' where id = $1", [s.t[4]]);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    expect(snap.teams.some((t) => t.teamId === s.t[4])).toBe(true);
    expect(await saveRest(f.manager54, s, rev, 5, restMatches(s, t5), snap)).toBe(rev + 1);
    expect((await scheduleRow(s)).status).toBe("published");
    // Une équipe refusée qui n'a joué aucune rencontre reste refusée dans l'instantané.
    const never = await addTeam(s, s.catA, 6);
    await db.query("update teams set status = 'rejected' where id = $1", [never]);
    const stranger = { ...snap, teams: [...snap.teams, { teamId: never, number: 6, name: "x", categoryId: s.catA }] };
    await expectRaise(saveRest(f.manager54, s, rev + 1, 5, restMatches(s, t5), stranger), "SCHEDULE_INVALID");
  });

  it("forfait au tour 3 puis retour : absence ouverte au tour 4, fermée au tour 7, comme teamAbsences", async () => {
    const s = await seed();
    const [t1, t2, t3, t4] = s.t.slice(1);
    await launchRounds(s, 1, 2, 3);
    await db.query("update teams set status = 'forfeit' where id = $1", [t4]);
    const prev1 = [...s.t.slice(1), ...s.b.slice(1)];
    const first: PlannedMatch[] = [];
    for (let r = 4; r <= 8; r++) first.push(rot(r, s.w1, s.catA, t1, r % 2 ? t2 : t3), rot(r, s.w3, s.catB, s.b[1], s.b[2]));
    const kept = s.draft.matches.filter((m) => m.phase === "rotation" && (m.round ?? 0) < 4);
    let rev = (await scheduleRow(s)).revision;
    await saveRest(f.manager54, s, rev, 4, first, await snapshotOf(s, { ...s.draft, matches: [...kept, ...first] }));
    const teamsNow = async () =>
      (
        await db.query<{ id: string; status: string; category_id: string }>(
          "select id, status, category_id from teams where tournament_id = $1",
          [s.id],
        )
      ).map((t) => ({ id: t.id, number: null, name: t.id, categoryId: t.category_id, groupId: t.category_id, status: t.status }));
    const expected1 = teamAbsences(prev1, await teamsNow(), first, 4);
    expect(expected1).toEqual({ [t4]: [[4, null]] });
    expect(await absences(s)).toEqual(expected1);

    // Retour : forfait annulé, tours 4 à 6 joués sans elle, recalcul au tour 7.
    await db.query("update teams set status = 'present' where id = $1", [t4]);
    await launchRounds(s, 1, 2, 3, 4, 5, 6);
    const second = [7, 8].flatMap((r) => [rot(r, s.w1, s.catA, t1, t4), rot(r, s.w2, s.catA, t2, t3), rot(r, s.w3, s.catB, s.b[1], s.b[2])]);
    rev = (await scheduleRow(s)).revision;
    const kept2 = [...kept, ...first.filter((m) => (m.round ?? 0) < 7)];
    await saveRest(f.manager54, s, rev, 7, second, await snapshotOf(s, { ...s.draft, matches: [...kept2, ...second] }));
    const expected2 = teamAbsences(prev1, await teamsNow(), second, 7, expected1);
    expect(expected2).toEqual({ [t4]: [[4, 7]] });
    expect(await absences(s)).toEqual(expected2);
    // Ni premier tour : elle était déjà au planning.
    expect(await one("select schedule_from_round from teams where id = $1", [t4])).toEqual({ schedule_from_round: null });
  });

  it("absence déjà en cours gardée ; revenue au tour même de son départ : absence effacée ; F = 1 : tout effacé", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const t4 = s.t[4];
    await db.query(`update teams set schedule_absences = '[[2, 3], [4, null]]' where id = $1`, [t4]);
    let rev = (await scheduleRow(s)).revision;
    await saveRest(f.manager54, s, rev, 5, restMatches(s, t5), await restSnapshot(s, t5, 5));
    expect(await absences(s)).toEqual({ [t4]: [[2, 3], [4, null]] });

    // Revenue et replacée au tour 5 alors que son absence commence au tour 5 : rien à compter.
    await db.query(`update teams set schedule_absences = '[[5, null]]', status = 'present' where id = $1`, [t4]);
    rev = (await scheduleRow(s)).revision;
    const back = restMatches(s, t5).map((m) => (m.round === 5 && m.workshopId === s.w2 ? rot(5, s.w2, s.catA, t5, t4) : m));
    await saveRest(f.manager54, s, rev, 5, back, await restSnapshot(s, t5, 5));
    expect(await absences(s)).toEqual({});

    const p = await seed({ status: "registration_open" });
    await db.query(`update teams set schedule_absences = '[[3, null]]' where id = $1`, [p.t[2]]);
    const prev = (await scheduleRow(p)).revision;
    expect(await saveRest(f.manager54, p, prev, 1, p.draft.matches, null)).toBe(prev + 1);
    expect(await absences(p)).toEqual({});
  });

  it("colonne d'absences : lisible par le chargé, jamais modifiable en direct", async () => {
    const [c] = await db.query<Record<string, boolean>>(`
      select has_column_privilege('anon', 'public.teams', 'schedule_absences', 'select, insert, update') anon_any,
        has_column_privilege('authenticated', 'public.teams', 'schedule_absences', 'select') auth_sel,
        has_column_privilege('authenticated', 'public.teams', 'schedule_absences', 'insert') auth_ins,
        has_column_privilege('authenticated', 'public.teams', 'schedule_absences', 'update') auth_upd`);
    expect(c).toEqual({ anon_any: false, auth_sel: true, auth_ins: false, auth_upd: false });
  });

  it("sans instantané alors que le jeu a commencé : refusé, la table reste ouverte", async () => {
    const s = await seed();
    await launchRounds(s, 1);
    const rev = (await scheduleRow(s)).revision;
    const later = s.draft.matches.filter((m) => m.phase === "rupture" || (m.round ?? 0) >= 2);
    await expectRaise(saveRest(f.manager54, s, rev, 2, later, null), "SCHEDULE_ROUND_STARTED");
    // Résultat de rupture seul (F = 1) : même refus.
    await launch(s, []);
    await db.query("update matches set result_locked = true where tournament_id = $1 and phase = 'rupture'", [s.id]);
    await expectRaise(saveRest(f.manager54, s, rev, 1, s.draft.matches.filter((m) => m.phase === "rotation"), null), "SCHEDULE_ROUND_STARTED");
    expect(await scheduleRow(s)).toMatchObject({ revision: rev, status: "published" });
    expect(await one<{ open: boolean }>("select public._results_open($1) open", [s.id])).toEqual({ open: true });
  });

  it("bloc de rupture lancé ou saisi pendant le calcul : SCHEDULE_ROUND_STARTED, rien n'est écrit", async () => {
    const s = await seed();
    const t5 = await midTournament(s);
    const rev = (await scheduleRow(s)).revision;
    const snap = await restSnapshot(s, t5, 5);
    const ids = await matchIds(s, "true");
    await launch(s, [...[1, 2, 3, 4].map((round) => ({ round })), { kind: "break", breakIndex: 1 }]);
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), snap), "SCHEDULE_ROUND_STARTED");
    await launchRounds(s, 1, 2, 3, 4);
    await db.query("update matches set result_locked = true where tournament_id = $1 and phase = 'rupture'", [s.id]);
    await expectRaise(saveRest(f.manager54, s, rev, 5, restMatches(s, t5), snap), "SCHEDULE_ROUND_STARTED");
    expect(await matchIds(s, "true")).toEqual(ids);
    expect((await scheduleRow(s)).revision).toBe(rev);
  });
});

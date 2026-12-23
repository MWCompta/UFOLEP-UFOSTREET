import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editDeadline } from "@/domain/ranking/deadlines";
import { shiftSnapshot, type DayDelay } from "@/domain/live/shift";
import { buildSnapshot, type PublishedSnapshot } from "@/domain/schedule/snapshot";
import { schedulePayload } from "@/lib/schedule/build";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Module 4b : déroulé en direct (lancer, pause, reprise, arrêt), retards par jour,
// ateliers fermés, écran géant, signal temps réel (migration 20261213001100_live.sql).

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
  w1: string;
  w2: string;
  wr: string; // rupture « duels » (bloc 0, jour 1)
  wf: string; // rupture « libre » (bloc 1, jour 2)
  t: string[]; // t[1..4]
  snapshot: PublishedSnapshot;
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

/**
 * Tournoi publié en cours (même déroulé que tests/fixtures/ranking-snapshot.ts) :
 * jour 1 : T1 09:00, T2 09:10, T3 09:20 (10 min), rupture « Duels » 09:30-09:50 (bloc 0) ;
 * jour 2 : T4 09:00, T5 09:10, rupture libre 09:20-09:40 (bloc 1).
 */
/**
 * Jour 1 commencé il y a 5 min (heure de Paris) : T1 en cours, la suite du jour 1 dans
 * l'heure, le jour 2 le lendemain (lancement permis à 6 h au plus du début prévu).
 */
function liveDays(): { day1: string; day2: string; startTime: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(Date.now() - 5 * 60_000))
      .map((p) => [p.type, p.value]),
  );
  const day1 = `${parts.year}-${parts.month}-${parts.day}`;
  const day2 = new Date(Date.parse(`${day1}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return { day1, day2, startTime: `${parts.hour}:${parts.minute}` };
}

async function seed(opts: { day1?: string; day2?: string; status?: string; live?: boolean } = {}): Promise<Seeded> {
  const live = opts.live ? liveDays() : null;
  const day1 = live?.day1 ?? opts.day1 ?? "2030-06-20";
  const day2 = live?.day2 ?? opts.day2 ?? "2030-06-21";
  const startTime = live?.startTime ?? "09:00";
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
    tieBreakers: ["points"],
  };
  const slug = `l-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi direct', 'rdv', $5, $6, $7, '{"mode":"final"}', 'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, day1, day2, JSON.stringify(settings)],
  );
  const catA = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
      [t.id],
    )
  ).id;
  const ws = async (activity: string, label: string, rule: string, inRotation: boolean, minutes = 10) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation)
         values ($1, $2, $3, 'Terrain 1', $4, $5, $6) returning id`,
        [t.id, activity, label, rule, minutes, inRotation],
      )
    ).id;
  const w1 = await ws(f.classicActivity, "Foot", '{"type":"versus"}', true, 8);
  const w2 = await ws(f.classicActivity, "Basket", '{"type":"versus"}', true, 7);
  const wr = await ws(f.ruptureActivity, "Duels", '{"type":"versus"}', false);
  const wf = await ws(f.ruptureActivity, "Libre", '{"type":"winners","winner":3,"other":0}', false);
  const teams = [""];
  for (let i = 1; i <= 4; i++)
    teams.push(
      (
        await one<{ id: string }>(
          `insert into teams (tournament_id, category_id, number, name, referent_name, referent_email, status, registered_via)
           values ($1, $2, $3, $4, 'Sam Durand', 'sam@example.org', 'confirmed', 'online') returning id`,
          [t.id, catA, i, `Équipe ${i} ${crypto.randomUUID().slice(0, 6)}`],
        )
      ).id,
    );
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
      { dayIndex: 1, date: day1, startTime, targetEndTime: null, roundCount: 3, categoryIds: null },
      { dayIndex: 2, date: day2, startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null },
    ],
    breaks: [
      {
        dayIndex: 1,
        afterRound: 3,
        kind: "rupture",
        label: "Duels",
        minutes: 20,
        workshopId: wr,
        ruptureFormat: "duels",
        sortOrder: 0,
      },
      {
        dayIndex: 2,
        afterRound: 5,
        kind: "rupture",
        label: "Libre",
        minutes: 20,
        workshopId: wf,
        ruptureFormat: "free",
        sortOrder: 1,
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
      { phase: "rupture", breakIndex: 0, workshopId: wr, groupId: catA, teams: pair(1, 4) },
    ],
  };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(schedulePayload(draft))]);
  const wref = (id: string, label: string, inRotation: boolean, isRupture: boolean, durationMinutes = 10) => ({
    id,
    label,
    locationLabel: "Terrain 1",
    ruleType: "versus",
    durationMinutes,
    inRotation,
    isRupture,
    ruptureFormat: "together" as const,
  });
  const snapshot = buildSnapshot(draft, {
    tournament: { id: t.id, name: "Tournoi direct", slug, startsOn: day1, endsOn: day2 },
    teams: teams
      .slice(1)
      .map((id, i) => ({ id, number: i + 1, name: `Équipe ${i + 1}`, categoryId: catA, groupId: catA, status: "confirmed" })),
    workshops: [
      wref(w1, "Foot", true, false, 8),
      wref(w2, "Basket", true, false, 7),
      wref(wr, "Duels", false, true),
      wref(wf, "Libre", false, true),
    ],
    categories: [{ id: catA, label: "11-14 ans" }],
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
  return { id: t.id, slug, catA, w1, w2, wr, wf, t: teams, snapshot, m };
}

const hex64 = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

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

function duel(a: string, b: string, sa: number, sb: number) {
  const res = (x: number, y: number) => (x > y ? ["win", 4] : x === y ? ["draw", 2] : ["loss", 1]) as [string, number];
  const [oa, pa] = res(sa, sb);
  const [ob, pb] = res(sb, sa);
  return [
    { teamId: a, score: sa, points: pa, outcome: oa, goalsFor: sa, goalsAgainst: sb, forfeit: false, card: null },
    { teamId: b, score: sb, points: pb, outcome: ob, goalsFor: sb, goalsAgainst: sa, forfeit: false, card: null },
  ];
}

const SAVE = "select public.save_match_result($1, $2, $3, $4) v";
const saveAs = async (
  userId: string,
  matchId: string,
  expected: number,
  teams: unknown,
  reason: string | null = null,
) => (await callAs<{ v: number }>(userId, SAVE, [matchId, expected, JSON.stringify(teams), reason]))[0].v;

const LAUNCH = "select public.live_launch($1, $2, $3, $4, $5, $6, $7)";
const launchRound = (userId: string, s: Seeded, day: number, round: number, play = 480, slot = 600) =>
  callAs(userId, LAUNCH, [s.id, day, "round", round, null, play, slot]);

type StateRow = {
  status: string;
  day_index: number | null;
  slot_kind: string | null;
  slot_round: number | null;
  slot_break_index: number | null;
  started_at: Date | null;
  paused_at: Date | null;
  paused_seconds: number;
  play_seconds: number | null;
  slot_seconds: number | null;
  launched: unknown[];
};
const state = (s: Seeded) => one<StateRow>("select * from live_state where tournament_id = $1", [s.id]);
const delayRow = (s: Seeded, day: number) =>
  one<{ seconds: number; from_start: Date } | undefined>(
    "select seconds, from_start from day_delays where tournament_id = $1 and day_index = $2",
    [s.id, day],
  );
const roundStart = (s: Seeded, round: number) => s.snapshot.rounds.find((r) => r.round === round)!.start;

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

describe("droits du pilotage", () => {
  it("table (scorekeeper), staff complet et chargé acceptés ; scorer, accueil, autre comité, anonyme refusés", async () => {
    const s = await seed({ live: true });
    for (const ok of [await staff(s, "scorekeeper"), await staff(s, "full"), f.manager54]) {
      await launchRound(ok, s, 1, 1);
      await callAs(ok, "select public.live_pause($1)", [s.id]);
      await callAs(ok, "select public.live_resume($1)", [s.id]);
      await callAs(ok, "select public.live_stop($1)", [s.id]);
      await callAs(ok, "select public.live_set_delay($1, 1, 60, $2)", [s.id, roundStart(s, 2)]);
      await callAs(ok, "select public.set_screen($1, 'podium', null)", [s.id]);
      await callAs(ok, "select public.set_workshop_closed($1, false, null)", [s.w1]);
    }
    for (const ko of [await staff(s, "scorer", [s.w1]), await staff(s, "reception"), f.manager57]) {
      await expectRaise(launchRound(ko, s, 1, 1), "FORBIDDEN");
      await expectRaise(callAs(ko, "select public.live_pause($1)", [s.id]), "FORBIDDEN");
      await expectRaise(callAs(ko, "select public.live_resume($1)", [s.id]), "FORBIDDEN");
      await expectRaise(callAs(ko, "select public.live_stop($1)", [s.id]), "FORBIDDEN");
      await expectRaise(
        callAs(ko, "select public.live_set_delay($1, 1, 60, $2)", [s.id, roundStart(s, 2)]),
        "FORBIDDEN",
      );
      await expectRaise(callAs(ko, "select public.set_screen($1, 'podium', null)", [s.id]), "FORBIDDEN");
      await expectRaise(callAs(ko, "select public.set_workshop_closed($1, true, 'x')", [s.w1]), "FORBIDDEN");
    }
    await expectDenied(callAs(null, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]));
    await expectDenied(callAs(null, "select public.set_screen($1, 'podium', null)", [s.id]));
  });

  it("tournoi non en cours : RESULTS_CLOSED ; set_screen accepté une fois le tournoi terminé", async () => {
    const closed = await seed({ status: "registration_closed" });
    await expectRaise(launchRound(f.manager54, closed, 1, 1), "RESULTS_CLOSED");
    await expectRaise(
      callAs(f.manager54, "select public.set_screen($1, 'podium', null)", [closed.id]),
      "RESULTS_CLOSED",
    );
    await expectRaise(
      callAs(f.manager54, "select public.set_workshop_closed($1, true, 'x')", [closed.w1]),
      "RESULTS_CLOSED",
    );
    const finished = await seed({ status: "finished" });
    await expectRaise(launchRound(f.manager54, finished, 1, 1), "RESULTS_CLOSED");
    await expectRaise(
      callAs(f.manager54, "select public.live_set_delay($1, 1, 60, $2)", [finished.id, roundStart(finished, 2)]),
      "RESULTS_CLOSED",
    );
    await callAs(f.manager54, "select public.set_screen($1, 'podium', null)", [finished.id]);
    expect(
      (await one<{ screen_mode: string }>("select screen_mode from live_state where tournament_id = $1", [finished.id]))
        .screen_mode,
    ).toBe("podium");
  });
});

describe("live_launch", () => {
  it("lance le créneau : état running, durées figées, créneau lancé, retard = maintenant − début prévu", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await launchRound(table, s, 1, 2);
    const st = await state(s);
    expect(st).toMatchObject({
      status: "running",
      day_index: 1,
      slot_kind: "round",
      slot_round: 2,
      slot_break_index: null,
      paused_at: null,
      paused_seconds: 0,
      play_seconds: 480,
      slot_seconds: 600,
      launched: [{ dayIndex: 1, kind: "round", round: 2, breakIndex: null }],
    });
    expect(Math.abs(st.started_at!.getTime() - Date.now())).toBeLessThan(2000);
    const d = (await delayRow(s, 1))!;
    expect(d.from_start.toISOString()).toBe(new Date(roundStart(s, 2)).toISOString());
    const expected = (Date.now() - Date.parse(roundStart(s, 2))) / 1000;
    expect(Math.abs(d.seconds - expected)).toBeLessThanOrEqual(2);
  });

  it("bloc (rupture) : lancé par son indice ; créneau inconnu ou durées invalides : LIVE_INVALID_SLOT", async () => {
    const s = await seed({ live: true });
    await callAs(f.manager54, LAUNCH, [s.id, 1, "break", null, 0, 600, 1200]);
    expect(await state(s)).toMatchObject({ slot_kind: "break", slot_round: null, slot_break_index: 0 });
    const bad: unknown[][] = [
      [s.id, 1, "round", 9, null, 480, 600], // tour inconnu
      [s.id, 1, "round", 4, null, 480, 600], // tour du jour 2
      [s.id, 2, "break", null, 0, 600, 1200], // bloc du jour 1
      [s.id, 1, "round", 1, 0, 480, 600], // tour avec indice de bloc
      [s.id, 1, "break", null, 7, 600, 1200], // bloc inconnu
      [s.id, 1, "pause", 1, null, 480, 600], // nature inconnue
      [s.id, 1, "round", 1, null, 700, 600], // jeu plus long que le créneau
      [s.id, 1, "round", 1, null, -1, 600],
      [s.id, 1, "round", 1, null, 0, 0],
      [s.id, 1, "round", 1, null, null, 600],
      [s.id, 1, "round", 1, null, 480, 599], // durée différente de la longueur prévue (600 s)
      [s.id, 1, "round", 1, null, 480, 1200],
      [s.id, 2, "round", 4, null, 480, 600], // jour 2 : début prévu à plus de 6 h
    ];
    for (const p of bad) await expectRaise(callAs(f.manager54, LAUNCH, p), "LIVE_INVALID_SLOT");
  });

  it("double clic (moins de 5 s) : rien ne change ; relancé plus tard : nouveau départ", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await launchRound(table, s, 1, 1);
    const first = await state(s);
    const delay1 = await delayRow(s, 1);
    await launchRound(table, s, 1, 1);
    const second = await state(s);
    expect(second.started_at).toEqual(first.started_at);
    expect(second.launched).toHaveLength(1);
    expect(await delayRow(s, 1)).toEqual(delay1);
    await db.query("update live_state set started_at = started_at - interval '10 seconds' where tournament_id = $1", [
      s.id,
    ]);
    await launchRound(table, s, 1, 1);
    const third = await state(s);
    expect(Math.abs(third.started_at!.getTime() - Date.now())).toBeLessThan(2000);
    expect(third.launched).toHaveLength(1);
  });

  it("lancer pendant une pause : le créneau précédent est remplacé, pause remise à zéro, retard non cumulé", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await launchRound(table, s, 1, 1);
    await callAs(table, "select public.live_pause($1)", [s.id]);
    await db.query(
      "update live_state set paused_at = paused_at - interval '90 seconds', paused_seconds = 30 where tournament_id = $1",
      [s.id],
    );
    await launchRound(table, s, 1, 2);
    expect(await state(s)).toMatchObject({
      status: "running",
      slot_round: 2,
      paused_at: null,
      paused_seconds: 0,
      launched: [
        { dayIndex: 1, kind: "round", round: 1, breakIndex: null },
        { dayIndex: 1, kind: "round", round: 2, breakIndex: null },
      ],
    });
    const d = (await delayRow(s, 1))!;
    expect(d.from_start.toISOString()).toBe(new Date(roundStart(s, 2)).toISOString());
    expect(Math.abs(d.seconds - (Date.now() - Date.parse(roundStart(s, 2))) / 1000)).toBeLessThanOrEqual(2);
  });
});

describe("créneau de phase finale (module 5)", () => {
  it("live_launch après un créneau « final » : périodes vidées, retard posé ; créneau final sans effet sur le retard", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await db.query(
      `update tournaments set finals = '{"format":"final","qualifiers":null,"seeding":"ranking",
         "thirdPlace":false,"placementMatches":false,"tieBreak":"sudden_death"}' where id = $1`,
      [s.id],
    );
    const plan = {
      matches: [
        {
          index: 0,
          round: 1,
          stage: "main",
          label: "Finale",
          template: "final",
          a: { kind: "seed", seed: 1 },
          b: { kind: "seed", seed: 2 },
          places: [1, 2],
        },
      ],
      byes: [],
    };
    await callAs(table, "select public.final_qualify($1, $2, $3, $4)", [
      s.id,
      s.catA,
      [s.t[1], s.t[2]],
      JSON.stringify(plan),
    ]);
    const { id: finalId } = await one<{ id: string }>("select id from final_matches where tournament_id = $1", [s.id]);
    await callAs(table, "select public.live_launch_final($1, 1, $2)", [
      s.id,
      JSON.stringify([{ matchId: finalId, idx: 0 }]),
    ]);
    // Gabarit « finale » : première période de 3 min.
    expect(await state(s)).toMatchObject({ slot_kind: "final", play_seconds: 180, slot_seconds: 180, launched: [] });
    expect(await delayRow(s, 1)).toBeUndefined();

    await launchRound(table, s, 1, 2);
    const st = await one<StateRow & { final_slots: unknown[] }>("select * from live_state where tournament_id = $1", [
      s.id,
    ]);
    expect(st).toMatchObject({ status: "running", slot_kind: "round", slot_round: 2, final_slots: [] });
    expect((await delayRow(s, 1))?.from_start).toEqual(new Date(roundStart(s, 2)));
  });
});

describe("pause, reprise, arrêt", () => {
  it("la durée de la pause s'ajoute à la pause cumulée et au retard du jour", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await launchRound(table, s, 1, 1);
    const before = (await delayRow(s, 1))!.seconds;
    await callAs(table, "select public.live_pause($1)", [s.id]);
    const paused = await state(s);
    expect(paused.status).toBe("paused");
    expect(Math.abs(paused.paused_at!.getTime() - Date.now())).toBeLessThan(2000);
    await expectRaise(callAs(table, "select public.live_pause($1)", [s.id]), "LIVE_NOT_RUNNING");
    await db.query("update live_state set paused_at = paused_at - interval '90 seconds' where tournament_id = $1", [
      s.id,
    ]);
    await callAs(table, "select public.live_resume($1)", [s.id]);
    const resumed = await state(s);
    expect(resumed).toMatchObject({ status: "running", paused_at: null });
    expect(Math.abs(resumed.paused_seconds - 90)).toBeLessThanOrEqual(1);
    const after = (await delayRow(s, 1))!.seconds;
    expect(Math.abs(after - before - 90)).toBeLessThanOrEqual(1);
    await expectRaise(callAs(table, "select public.live_resume($1)", [s.id]), "LIVE_NOT_PAUSED");
  });

  it("rien de lancé : pause et arrêt LIVE_NOT_RUNNING, reprise LIVE_NOT_PAUSED", async () => {
    const s = await seed();
    await expectRaise(callAs(f.manager54, "select public.live_pause($1)", [s.id]), "LIVE_NOT_RUNNING");
    await expectRaise(callAs(f.manager54, "select public.live_stop($1)", [s.id]), "LIVE_NOT_RUNNING");
    await expectRaise(callAs(f.manager54, "select public.live_resume($1)", [s.id]), "LIVE_NOT_PAUSED");
  });

  it("arrêt : over (aussi depuis une pause) ; second arrêt sans effet ; pause impossible ensuite", async () => {
    const s = await seed({ live: true });
    await launchRound(f.manager54, s, 1, 1);
    await callAs(f.manager54, "select public.live_pause($1)", [s.id]);
    await callAs(f.manager54, "select public.live_stop($1)", [s.id]);
    expect(await state(s)).toMatchObject({ status: "over", slot_round: 1 });
    await callAs(f.manager54, "select public.live_stop($1)", [s.id]);
    expect((await state(s)).status).toBe("over");
    await expectRaise(callAs(f.manager54, "select public.live_pause($1)", [s.id]), "LIVE_NOT_RUNNING");
  });
});

describe("_shift et _result_deadline : même règle que shiftInstant / shiftSnapshot + editDeadline", () => {
  const setDelay = (s: Seeded, day: number, seconds: number, fromStart: string) =>
    db.query(
      `insert into day_delays (tournament_id, day_index, seconds, from_start) values ($1, $2, $3, $4)
       on conflict (tournament_id, day_index) do update set seconds = excluded.seconds, from_start = excluded.from_start`,
      [s.id, day, seconds, fromStart],
    );
  const shift = async (s: Seeded, day: number, ts: string) =>
    (await one<{ x: Date }>("select public._shift($1, $2, $3) x", [s.id, day, ts])).x.toISOString();
  const deadline = async (matchId: string) =>
    (await one<{ d: Date }>("select public._result_deadline($1) d", [matchId])).d.toISOString();
  const iso = (x: string) => new Date(x).toISOString();

  it("_shift : instant ≥ début de référence du même jour décalé ; antérieur ou autre jour intact ; négatif permis", async () => {
    const s = await seed({ day1: "2026-06-20", day2: "2026-06-21" });
    expect(await shift(s, 1, "2026-06-20T09:30:00+02:00")).toBe(iso("2026-06-20T09:30:00+02:00"));
    await setDelay(s, 1, 720, "2026-06-20T09:10:00+02:00");
    expect(await shift(s, 1, "2026-06-20T09:09:59+02:00")).toBe(iso("2026-06-20T09:09:59+02:00"));
    expect(await shift(s, 1, "2026-06-20T09:10:00+02:00")).toBe(iso("2026-06-20T09:22:00+02:00"));
    expect(await shift(s, 1, "2026-06-20T10:00:00+02:00")).toBe(iso("2026-06-20T10:12:00+02:00"));
    expect(await shift(s, 2, "2026-06-21T10:00:00+02:00")).toBe(iso("2026-06-21T10:00:00+02:00"));
    await setDelay(s, 1, -300, "2026-06-20T09:10:00+02:00");
    expect(await shift(s, 1, "2026-06-20T10:00:00+02:00")).toBe(iso("2026-06-20T09:55:00+02:00"));
    expect((await one<{ x: Date | null }>("select public._shift($1, 1, null) x", [s.id])).x).toBeNull();
  });

  const dm = (round: number | null, breakIndex: number | null, dayIndex: number) => ({
    phase: (round === null ? "rupture" : "rotation") as "rotation" | "rupture",
    round,
    breakIndex,
    dayIndex,
  });

  it("cas des tests unitaires (live-shift.test.ts) : chaque délai identique en SQL et en TS", async () => {
    const s = await seed({ day1: "2026-06-20", day2: "2026-06-21" });
    const cases: { delay: DayDelay | null; expected: [string, ReturnType<typeof dm>, string][] }[] = [
      {
        // Sans retard : début du tour suivant ; dernier tour du jour et rupture : fin + 15 min.
        delay: null,
        expected: [
          [s.m.r1w1, dm(1, null, 1), "2026-06-20T09:10:00+02:00"],
          [s.m.r3w1, dm(3, null, 1), "2026-06-20T09:45:00+02:00"],
          [s.m.rup, dm(null, 0, 1), "2026-06-20T10:05:00+02:00"],
        ],
      },
      {
        // 720 s à partir du début de T2 : le délai de T1 (début de T2) recule de 12 min.
        delay: { dayIndex: 1, seconds: 720, fromStart: "2026-06-20T09:10:00+02:00" },
        expected: [
          [s.m.r1w1, dm(1, null, 1), "2026-06-20T09:22:00+02:00"],
          [s.m.r2w1, dm(2, null, 1), "2026-06-20T09:32:00+02:00"],
          [s.m.r3w2, dm(3, null, 1), "2026-06-20T09:57:00+02:00"],
          [s.m.rup, dm(null, 0, 1), "2026-06-20T10:17:00+02:00"],
          [s.m.r4w1, dm(4, null, 2), "2026-06-21T09:10:00+02:00"],
        ],
      },
      {
        // Cas de live-shift.test.ts : 300 s à partir de 09:10.
        delay: { dayIndex: 1, seconds: 300, fromStart: "2026-06-20T09:10:00+02:00" },
        expected: [
          [s.m.r1w1, dm(1, null, 1), "2026-06-20T09:15:00+02:00"],
          [s.m.r3w1, dm(3, null, 1), "2026-06-20T09:50:00+02:00"],
        ],
      },
      {
        // Référence au milieu de T3 (09:25) : T3 commence avant, il garde sa fin (09:30 + 15) ;
        // la rupture (09:30) commence après, elle est décalée en entier.
        delay: { dayIndex: 1, seconds: 600, fromStart: "2026-06-20T09:25:00+02:00" },
        expected: [
          [s.m.r2w1, dm(2, null, 1), "2026-06-20T09:20:00+02:00"],
          [s.m.r3w1, dm(3, null, 1), "2026-06-20T09:45:00+02:00"],
          [s.m.rup, dm(null, 0, 1), "2026-06-20T10:15:00+02:00"],
        ],
      },
      {
        // Retard négatif à partir de T3 : le délai de T2 (début de T3) avance.
        delay: { dayIndex: 1, seconds: -300, fromStart: "2026-06-20T09:20:00+02:00" },
        expected: [
          [s.m.r2w2, dm(2, null, 1), "2026-06-20T09:15:00+02:00"],
          [s.m.r3w1, dm(3, null, 1), "2026-06-20T09:40:00+02:00"],
        ],
      },
    ];
    for (const c of cases) {
      if (c.delay) await setDelay(s, c.delay.dayIndex, c.delay.seconds, c.delay.fromStart);
      const shifted = shiftSnapshot(s.snapshot, c.delay ? [c.delay] : []);
      for (const [matchId, m, expected] of c.expected) {
        expect(await deadline(matchId), `${JSON.stringify(c.delay)} ${JSON.stringify(m)}`).toBe(iso(expected));
        expect(iso(editDeadline(shifted, m))).toBe(iso(expected));
      }
    }
  });
});

describe("_match_start : début décalé (forfait de journée)", () => {
  it("un tour prévu passé mais retardé dans le futur est marqué forfait ; le tour d'avant non", async () => {
    const s = await seed({ day1: "2020-06-20", day2: "2030-06-21" });
    const r2 = Date.parse(roundStart(s, 2));
    // Retard du jour 1 à partir de T2 : T2 commence dans une heure.
    const seconds = Math.ceil((Date.now() - r2) / 1000) + 3600;
    await db.query("insert into day_delays (tournament_id, day_index, seconds, from_start) values ($1, 1, $2, $3)", [
      s.id,
      seconds,
      roundStart(s, 2),
    ]);
    const start = async (matchId: string) =>
      (await one<{ x: Date }>("select public._match_start($1) x", [matchId])).x.getTime();
    expect(await start(s.m.r1w1)).toBe(Date.parse(roundStart(s, 1)));
    expect(await start(s.m.r2w1)).toBe(r2 + seconds * 1000);
    const table = await staff(s, "scorekeeper");
    const ids = (await callAs<{ ids: string[] }>(table, "select public.declare_day_forfeit($1) ids", [s.t[1]]))[0].ids;
    expect(ids).toEqual([s.m.r2w1, s.m.r3w1, s.m.rup, s.m.r4w1, s.m.r5w1]);
  });
});

describe("live_set_delay", () => {
  it("retard manuel à partir d'un début d'entrée du jour ; ±6 h au plus ; remplace le précédent", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const SET = "select public.live_set_delay($1, $2, $3, $4)";
    await callAs(table, SET, [s.id, 1, 720, roundStart(s, 2)]);
    expect(await delayRow(s, 1)).toEqual({ seconds: 720, from_start: new Date(roundStart(s, 2)) });
    const rupture = s.snapshot.timeline.find((e) => e.breakIndex === 0)!.start;
    await callAs(table, SET, [s.id, 1, -21600, rupture]);
    expect(await delayRow(s, 1)).toEqual({ seconds: -21600, from_start: new Date(rupture) });
    await callAs(table, SET, [s.id, 1, 21600, roundStart(s, 1)]);
    for (const p of [
      [s.id, 1, 25200, roundStart(s, 2)], // 7 h
      [s.id, 1, -21601, roundStart(s, 2)],
      [s.id, 1, null, roundStart(s, 2)],
      [s.id, 1, 60, "2030-06-20T09:05:00+02:00"], // pas un début d'entrée
      [s.id, 1, 60, roundStart(s, 4)], // entrée du jour 2
      [s.id, 3, 60, roundStart(s, 1)], // jour inconnu
      [s.id, 1, 60, null],
    ])
      await expectRaise(callAs(table, SET, p), "DELAY_INVALID");
    expect(await delayRow(s, 1)).toEqual({ seconds: 21600, from_start: new Date(roundStart(s, 1)) });
  });
});

describe("ateliers fermés", () => {
  it("motif exigé ; saisie refusée tant qu'il est fermé (première saisie et correction) ; réouverture", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const CLOSE = "select public.set_workshop_closed($1, $2, $3)";
    await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 1));
    await expectRaise(callAs(table, CLOSE, [s.w1, true, null]), "CLOSE_REASON_REQUIRED");
    await expectRaise(callAs(table, CLOSE, [s.w1, true, "   "]), "CLOSE_REASON_REQUIRED");
    await expectRaise(callAs(table, CLOSE, [s.w1, true, "x".repeat(501)]), "INVALID_REASON");
    await callAs(table, CLOSE, [s.w1, true, "Terrain inondé"]);
    const w = await one<{ closed_at: Date; closed_reason: string }>(
      "select closed_at, closed_reason from workshops where id = $1",
      [s.w1],
    );
    expect(w.closed_reason).toBe("Terrain inondé");
    expect(Math.abs(w.closed_at.getTime() - Date.now())).toBeLessThan(2000);

    await expectRaise(saveAs(table, s.m.r2w1, 0, duel(s.t[3], s.t[1], 2, 2)), "WORKSHOP_CLOSED");
    await expectRaise(saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 4, 1)), "WORKSHOP_CLOSED");
    // Les autres ateliers restent ouverts ; le résultat déjà saisi reste en base.
    expect(await saveAs(table, s.m.r1w2, 0, duel(s.t[3], s.t[4], 1, 0))).toBe(1);
    expect((await db.query("select 1 from match_results where match_id = $1", [s.m.r1w1])).length).toBe(1);

    await callAs(table, CLOSE, [s.w1, false, null]);
    expect(await one("select closed_at, closed_reason from workshops where id = $1", [s.w1])).toEqual({
      closed_at: null,
      closed_reason: null,
    });
    expect(await saveAs(table, s.m.r2w1, 0, duel(s.t[3], s.t[1], 2, 2))).toBe(1);
    expect(await saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 4, 1))).toBe(2);

    const audit = await db.query<{ action: string; actor_id: string; details: Record<string, unknown> }>(
      "select action, actor_id, details from audit_log where entity = 'workshop' and entity_id = $1 order by created_at, id",
      [s.w1],
    );
    expect(audit.map((a) => a.action)).toEqual(["workshop.closed", "workshop.reopened"]);
    expect(audit[0].details).toEqual({ tournament_id: s.id, workshop_id: s.w1 });
    expect(JSON.stringify(audit)).not.toContain("inondé");
  });

  it("fermer deux fois, rouvrir un atelier ouvert : sans nouvelle trace ; atelier inconnu : FORBIDDEN", async () => {
    const s = await seed();
    const CLOSE = "select public.set_workshop_closed($1, $2, $3)";
    await callAs(f.manager54, CLOSE, [s.w2, false, null]);
    await callAs(f.manager54, CLOSE, [s.w2, true, "Panne"]);
    const at = (await one<{ closed_at: Date }>("select closed_at from workshops where id = $1", [s.w2])).closed_at;
    await callAs(f.manager54, CLOSE, [s.w2, true, "Panne de courant"]);
    expect(await one("select closed_at, closed_reason from workshops where id = $1", [s.w2])).toEqual({
      closed_at: at,
      closed_reason: "Panne de courant",
    });
    const n = await db.query("select 1 from audit_log where entity = 'workshop' and entity_id = $1", [s.w2]);
    expect(n).toHaveLength(1);
    await expectRaise(callAs(f.manager54, CLOSE, [crypto.randomUUID(), true, "x"]), "FORBIDDEN");
  });

  it("fermeture par set_workshop_closed seulement : écriture directe de closed_at / closed_reason refusée", async () => {
    const s = await seed();
    await expectDenied(callAs(f.manager54, "update workshops set closed_at = now() where id = $1", [s.w1]));
    await expectDenied(callAs(f.manager54, "update workshops set closed_reason = 'x' where id = $1", [s.w1]));
    await expectDenied(
      callAs(
        f.manager54,
        `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes, closed_at)
         values ($1, $2, 'Fermé', '{"type":"versus"}', 10, now())`,
        [s.id, f.classicActivity],
      ),
    );
    // Les écritures de la page Ateliers (ateliers/actions.ts) restent permises au chargé.
    const updated = await callAs<{ id: string }>(
      f.manager54,
      `update workshops set label = 'Foot 2', location_label = 'Terrain 2', educators = 'Ana', duration_minutes = 12,
         rule = '{"type":"versus"}', in_rotation = true, sort_order = 5
       where id = $1 and tournament_id = $2 returning id`,
      [s.w1, s.id],
    );
    expect(updated).toEqual([{ id: s.w1 }]);
    await callAs(
      f.manager54,
      `insert into workshops (tournament_id, activity_id, label, rule, duration_minutes, in_rotation, sort_order)
       values ($1, $2, 'Nouvel atelier', '{"type":"versus"}', 10, true, 9)`,
      [s.id, f.classicActivity],
    );
    await callAs(f.manager54, "delete from workshops where tournament_id = $1 and label = 'Nouvel atelier'", [s.id]);
    await callAs(f.manager54, "select public.set_workshop_plan_position($1, 0.5, 0.5)", [s.w1]);
    expect(await one("select closed_at, closed_reason, plan_x from workshops where id = $1", [s.w1])).toEqual({
      closed_at: null,
      closed_reason: null,
      plan_x: "0.5",
    });
  });

  it("rencontre libre sur un atelier fermé : WORKSHOP_CLOSED", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const free = (
      await one<{ id: string }>("select id from schedule_breaks where tournament_id = $1 and workshop_id = $2", [
        s.id,
        s.wf,
      ])
    ).id;
    await callAs(table, "select public.set_workshop_closed($1, true, 'Pluie')", [s.wf]);
    await expectRaise(
      callAs(table, "select public.create_free_match($1, $2, $3, $4)", [s.id, free, s.wf, [s.t[1], s.t[2]]]),
      "WORKSHOP_CLOSED",
    );
    await callAs(table, "select public.set_workshop_closed($1, false, null)", [s.wf]);
    await callAs(table, "select public.create_free_match($1, $2, $3, $4)", [s.id, free, s.wf, [s.t[1], s.t[2]]]);
  });

  it("le motif n'est lisible directement par aucun utilisateur connecté (chargé compris)", async () => {
    const s = await seed();
    await callAs(f.manager54, "select public.set_workshop_closed($1, true, 'Secret')", [s.w1]);
    await expectDenied(callAs(f.manager54, "select closed_reason from workshops where id = $1", [s.w1]));
    const rows = await callAs<{ closed_at: Date }>(f.manager54, "select id, closed_at from workshops where id = $1", [
      s.w1,
    ]);
    expect(rows[0].closed_at).not.toBeNull();
  });
});

describe("set_screen", () => {
  it("annonce exigée (≤ 280 caractères) ; modes inconnus refusés ; podium et défilement sans texte", async () => {
    const s = await seed();
    const table = await staff(s, "scorekeeper");
    const SET = "select public.set_screen($1, $2, $3)";
    await expectRaise(callAs(table, SET, [s.id, "announcement", ""]), "SCREEN_INVALID");
    await expectRaise(callAs(table, SET, [s.id, "announcement", "   "]), "SCREEN_INVALID");
    await expectRaise(callAs(table, SET, [s.id, "announcement", null]), "SCREEN_INVALID");
    await expectRaise(callAs(table, SET, [s.id, "announcement", "a".repeat(281)]), "SCREEN_INVALID");
    await expectRaise(callAs(table, SET, [s.id, "fullscreen", null]), "SCREEN_INVALID");
    await expectRaise(callAs(table, SET, [s.id, null, null]), "SCREEN_INVALID");
    await callAs(table, SET, [s.id, "announcement", "a".repeat(280)]);
    expect(
      await one("select status, screen_mode, announcement from live_state where tournament_id = $1", [s.id]),
    ).toEqual({
      status: "idle",
      screen_mode: "announcement",
      announcement: "a".repeat(280),
    });
    await callAs(table, SET, [s.id, "podium", "ignoré"]);
    expect(await one("select screen_mode, announcement from live_state where tournament_id = $1", [s.id])).toEqual({
      screen_mode: "podium",
      announcement: null,
    });
    await callAs(table, SET, [s.id, "rotation", null]);
    expect(
      (await one<{ screen_mode: string }>("select screen_mode from live_state where tournament_id = $1", [s.id]))
        .screen_mode,
    ).toBe("rotation");
  });
});

describe("public_live", () => {
  type Live = {
    tournamentId: string;
    serverNow: string;
    state: Record<string, unknown>;
    launched: unknown[];
    delays: { dayIndex: number; seconds: number; fromStart: string }[];
    closedWorkshopIds: string[];
    screen: { mode: string; announcement: string | null };
  };
  const read = async (slug: string) =>
    (await callAs<{ r: Live | null }>(null, "select public.public_live($1) r", [slug]))[0].r;

  it("anonyme : rien de lancé → état idle, listes vides, défilement", async () => {
    const s = await seed();
    const r = (await read(s.slug))!;
    expect(Object.keys(r).sort()).toEqual(
      ["closedWorkshopIds", "delays", "launched", "screen", "serverNow", "state", "tournamentId"].sort(),
    );
    expect(Math.abs(Date.parse(r.serverNow) - Date.now())).toBeLessThan(2000);
    expect(r).toMatchObject({
      tournamentId: s.id,
      state: {
        status: "idle",
        slot: null,
        finalSlots: [],
        startedAt: null,
        pausedAt: null,
        pausedSeconds: 0,
        playSeconds: 0,
        slotSeconds: 0,
      },
      launched: [],
      delays: [],
      closedWorkshopIds: [],
      screen: { mode: "rotation", announcement: null },
    });
  });

  it("état, créneaux lancés, retards, ateliers fermés, écran ; ni motif, ni auteur", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper", [], "Léa");
    await launchRound(table, s, 1, 1);
    await callAs(table, "select public.live_pause($1)", [s.id]);
    await callAs(table, "select public.live_set_delay($1, 2, -120, $2)", [s.id, roundStart(s, 5)]);
    await callAs(table, "select public.set_workshop_closed($1, true, 'Motif secret')", [s.w2]);
    await callAs(table, "select public.set_screen($1, 'announcement', 'Repas à midi')", [s.id]);
    const r = (await read(s.slug))!;
    const st = await state(s);
    expect(Object.keys(r.state).sort()).toEqual(
      ["finalSlots", "pausedAt", "pausedSeconds", "playSeconds", "slot", "slotSeconds", "startedAt", "status"].sort(),
    );
    expect(r.state).toMatchObject({
      status: "paused",
      slot: { dayIndex: 1, kind: "round", round: 1, breakIndex: null },
      pausedSeconds: 0,
      playSeconds: 480,
      slotSeconds: 600,
    });
    expect(Date.parse(r.state.startedAt as string)).toBe(st.started_at!.getTime());
    expect(Date.parse(r.state.pausedAt as string)).toBe(st.paused_at!.getTime());
    expect(r.launched).toEqual([{ dayIndex: 1, kind: "round", round: 1, breakIndex: null }]);
    expect(r.delays.map((d) => [d.dayIndex, d.seconds, Date.parse(d.fromStart)])).toEqual([
      [1, (await delayRow(s, 1))!.seconds, Date.parse(roundStart(s, 1))],
      [2, -120, Date.parse(roundStart(s, 5))],
    ]);
    expect(r.closedWorkshopIds).toEqual([s.w2]);
    expect(r.screen).toEqual({ mode: "announcement", announcement: "Repas à midi" });
    const text = JSON.stringify(r);
    for (const forbidden of [
      "closed_reason",
      "closedReason",
      "reason",
      "Motif",
      "Léa",
      table,
      f.manager54,
      "version",
      "author",
      "Sam Durand",
    ])
      expect(text).not.toContain(forbidden);
  });

  it("null pour un tournoi brouillon, un planning non publié, un slug inconnu", async () => {
    const s = await seed();
    expect(await read("inconnu-xyz")).toBeNull();
    await db.query("update schedules set published_snapshot = null where tournament_id = $1", [s.id]);
    expect(await read(s.slug)).toBeNull();
    const d = await seed();
    await db.query(
      `begin; set local session_replication_role = replica; update tournaments set status = 'draft' where id = '${d.id}'; commit;`,
    );
    expect(await read(d.slug)).toBeNull();
  });
});

describe("signal temps réel", () => {
  // La base de test n'a pas Supabase Realtime : un faux realtime.send enregistre les appels
  // dans un schéma propre au test. Fin : realtime.send d'origine rétabli (ou retiré s'il
  // n'existait pas), schéma realtime retiré seulement s'il a été créé ici.
  const FAKE_SEND = `
    create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language sql as $$
      insert into ufolep_live_test.calls (payload, event, topic, private) values (payload, event, topic, private);
    $$;`;
  const SEND = "realtime.send(jsonb,text,text,boolean)";
  let schemaExisted = false;
  let originalSend: string | null = null;
  beforeAll(async () => {
    schemaExisted = (await one<{ x: boolean }>("select to_regnamespace('realtime') is not null x")).x;
    originalSend = (
      await one<{ def: string | null }>(
        "select case when to_regprocedure($1) is not null then pg_get_functiondef(to_regprocedure($1)) end def",
        [SEND],
      )
    ).def;
    await db.query(`
      create schema if not exists realtime;
      create schema ufolep_live_test;
      create table ufolep_live_test.calls (id serial primary key, payload jsonb, event text, topic text, private boolean);`);
    await db.query(FAKE_SEND);
  });
  afterAll(async () => {
    if (originalSend) await db.query(originalSend);
    else await db.query(`drop function if exists ${SEND}`);
    if (!schemaExisted) await db.query("drop schema if exists realtime");
    await db.query("drop schema if exists ufolep_live_test cascade");
  });
  const calls = async (s: Seeded) =>
    db.query<{ payload: { at: string }; event: string; private: boolean }>(
      "select payload, event, private from ufolep_live_test.calls where topic = $1 order by id",
      [`tournament:${s.id}`],
    );

  it("un signal sans contenu par écriture utile (un seul par transaction)", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    expect(await calls(s)).toHaveLength(0);
    await launchRound(table, s, 1, 1); // live_state + day_delays : un seul signal
    let c = await calls(s);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ event: "changed", private: false });
    expect(Object.keys(c[0].payload)).toEqual(["at"]);
    const steps: [string, () => Promise<unknown>][] = [
      ["résultat", () => saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 1))],
      ["correction", () => saveAs(table, s.m.r1w1, 1, duel(s.t[1], s.t[2], 3, 2))],
      ["11 Story", () => callAs(table, "select public.save_story_result($1, $2, true, 3)", [s.id, s.t[3]])],
      ["tirage", () => callAs(table, "select public.set_tie_draw($1, $2, $3)", [s.id, s.catA, [s.t[2], s.t[1]]])],
      ["pause", () => callAs(table, "select public.live_pause($1)", [s.id])],
      ["retard", () => callAs(table, "select public.live_set_delay($1, 1, 60, $2)", [s.id, roundStart(s, 2)])],
      ["fermeture", () => callAs(table, "select public.set_workshop_closed($1, true, 'x')", [s.w2])],
      ["écran", () => callAs(table, "select public.set_screen($1, 'podium', null)", [s.id])],
      ["forfait", () => callAs(table, "select public.declare_day_forfeit($1)", [s.t[4]])],
    ];
    for (const [label, step] of steps) {
      const before = (await calls(s)).length;
      await step();
      c = await calls(s);
      expect(c.length - before, label).toBe(1);
    }
    // Modification d'atelier sans changement de fermeture : aucun signal.
    const before = (await calls(s)).length;
    await db.query("update workshops set label = 'Foot 2' where id = $1", [s.w1]);
    await db.query("update teams set name = name || ' bis' where id = $1", [s.t[1]]);
    expect((await calls(s)).length).toBe(before);
  });

  it("realtime.send en erreur : l'écriture réussit quand même", async () => {
    const s = await seed({ live: true });
    const table = await staff(s, "scorekeeper");
    await db.query(`
      create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true)
      returns void language plpgsql as $$ begin raise exception 'realtime indisponible'; end; $$;`);
    try {
      await launchRound(table, s, 1, 1);
      expect(await saveAs(table, s.m.r1w1, 0, duel(s.t[1], s.t[2], 3, 1))).toBe(1);
      await callAs(table, "select public.set_workshop_closed($1, true, 'x')", [s.w2]);
      expect((await state(s)).status).toBe("running");
    } finally {
      await db.query(FAKE_SEND);
    }
  });

  it("sans realtime.send (base sans Realtime) : _notify_live ne fait rien", async () => {
    const s = await seed({ live: true });
    await db.query(`drop function ${SEND}`);
    try {
      await db.query("select public._notify_live($1)", [s.id]);
      await launchRound(f.manager54, s, 1, 1);
      expect((await state(s)).status).toBe("running");
    } finally {
      await db.query(FAKE_SEND);
    }
  });
});

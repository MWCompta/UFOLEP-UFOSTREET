import { beforeAll, describe, expect, it } from "vitest";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft } from "@/domain/schedule/types";
import { beginAsUser, createUser, db, expectDenied, expectRaise } from "./harness";

// Module 6b : journal du chrono (live_events) et statistiques d'organisation
// (migration 20261227001900_live_journal.sql).

type Fixtures = {
  manager54: string;
  outsider: string;
  c54: string;
  programId: string;
  seasonId: string;
  classicActivity: string;
};

type Seeded = {
  id: string;
  slug: string;
  catA: string;
  w1: string;
  w2: string;
  t: string[]; // t[1..4]
  roundStart: (round: number) => string;
  m: Record<string, string>; // r<tour>w<atelier>
};

type EventRow = {
  kind: string;
  day_index: number | null;
  slot: Record<string, unknown> | null;
  delay_minutes: number | null;
  status: string | null;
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

/** Jour unique commencé il y a 5 min (heure de Paris) : lancement permis à 6 h au plus du début prévu. */
function liveDay(): { day: string; startTime: string } {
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
  return { day: `${parts.year}-${parts.month}-${parts.day}`, startTime: `${parts.hour}:${parts.minute}` };
}

/** Tournoi en cours, planning publié : un jour, 3 tours de 10 min sur Foot et Basket, 4 équipes. */
async function seed(): Promise<Seeded> {
  const { day, startTime } = liveDay();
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
    ruptures: 0,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points"],
  };
  const slug = `j-${crypto.randomUUID().slice(0, 12)}`;
  const t = await one<{ id: string }>(
    `insert into tournaments (committee_id, program_id, season_id, slug, name, event_type,
       starts_on, ends_on, settings, finals, status)
     values ($1, $2, $3, $4, 'Tournoi journal', 'rdv', $5, $5, $6, '{"mode":"final"}', 'registration_closed')
     returning id`,
    [f.c54, f.programId, f.seasonId, slug, day, JSON.stringify(settings)],
  );
  const catA = (
    await one<{ id: string }>(
      "insert into tournament_categories (tournament_id, label) values ($1, '11-14 ans') returning id",
      [t.id],
    )
  ).id;
  const ws = async (label: string, order: number) =>
    (
      await one<{ id: string }>(
        `insert into workshops (tournament_id, activity_id, label, location_label, rule, duration_minutes, in_rotation, sort_order)
         values ($1, $2, $3, 'Terrain 1', '{"type":"versus"}', 8, true, $4) returning id`,
        [t.id, f.classicActivity, label, order],
      )
    ).id;
  const w1 = await ws("Foot", 0);
  const w2 = await ws("Basket", 1);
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
  const rot = (round: number, workshopId: string, a: number, b: number) => ({
    phase: "rotation" as const,
    round,
    workshopId,
    groupId: catA,
    teams: [
      { teamId: teams[a], position: 1 },
      { teamId: teams[b], position: 2 },
    ],
  });
  const draft: ScheduleDraft = {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [{ dayIndex: 1, date: day, startTime, targetEndTime: null, roundCount: 3, categoryIds: null }],
    breaks: [],
    matches: [
      rot(1, w1, 1, 2),
      rot(1, w2, 3, 4),
      rot(2, w1, 3, 1),
      rot(2, w2, 2, 4),
      rot(3, w1, 1, 4),
      rot(3, w2, 2, 3),
    ],
  };
  await callAs(f.manager54, "select public.save_schedule($1, 0, $2)", [t.id, JSON.stringify(draft)]);
  const wref = (id: string, label: string) => ({
    id,
    label,
    locationLabel: "Terrain 1",
    ruleType: "versus",
    durationMinutes: 8,
    inRotation: true,
    isRupture: false,
    ruptureFormat: "together" as const,
  });
  const snapshot = buildSnapshot(draft, {
    tournament: { id: t.id, name: "Tournoi journal", slug, startsOn: day, endsOn: day },
    teams: teams
      .slice(1)
      .map((id, i) => ({
        id,
        number: i + 1,
        name: `Équipe ${i + 1}`,
        categoryId: catA,
        groupId: catA,
        status: "confirmed",
      })),
    workshops: [wref(w1, "Foot"), wref(w2, "Basket")],
    categories: [{ id: catA, label: "11-14 ans" }],
    groups: [],
    generatedAt: new Date().toISOString(),
  });
  await callAs(f.manager54, "select public.publish_schedule($1, 1, $2)", [t.id, JSON.stringify(snapshot)]);
  await db.query("update tournaments set status = 'in_progress' where id = $1", [t.id]);
  const rows = await db.query<{ id: string; round: number; workshop_id: string }>(
    "select id, round, workshop_id from matches where tournament_id = $1",
    [t.id],
  );
  const m: Record<string, string> = {};
  for (const r of rows) m[`r${r.round}w${r.workshop_id === w1 ? 1 : 2}`] = r.id;
  return {
    id: t.id,
    slug,
    catA,
    w1,
    w2,
    t: teams,
    roundStart: (round) => snapshot.rounds.find((r) => r.round === round)!.start,
    m,
  };
}

const hex64 = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");

/** Accès staff du tournoi (jeton + un accès par nom donné). */
async function staff(s: Seeded, role: string, names: string[], opts: { revoked?: boolean } = {}): Promise<string[]> {
  const tok = await one<{ id: string }>(
    `insert into staff_tokens (tournament_id, token_hash, label, staff_role, expires_at, revoked_at)
     values ($1, $2, 'Accès', $3, now() + interval '1 day', $4) returning id`,
    [s.id, hex64(), role, opts.revoked ? new Date().toISOString() : null],
  );
  const users: string[] = [];
  for (const name of names) {
    const u = await createUser({ anonymous: true });
    await db.query("insert into staff_grants (token_id, user_id, display_name) values ($1, $2, $3)", [tok.id, u, name]);
    users.push(u);
  }
  return users;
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

const LAUNCH = "select public.live_launch($1, $2, $3, $4, $5, $6, $7)";
const STATS = "select public.tournament_organisation_stats($1) r";
const SAVE = "select public.save_match_result($1, $2, $3, $4) v";

const events = (s: Seeded) =>
  db.query<EventRow>(
    "select kind, day_index, slot, delay_minutes, status from live_events where tournament_id = $1 order by id",
    [s.id],
  );
const chronoEvents = async (s: Seeded) => (await events(s)).filter((e) => e.kind !== "status");

type OrganisationStats = {
  events: {
    at: string;
    kind: string;
    dayIndex: number | null;
    slot: unknown;
    delayMinutes: number | null;
    status: string | null;
  }[];
  corrections: { total: number; afterClose: number | null };
  staffCount: number;
  resultsByWorkshop: { workshopId: string; label: string; entered: number; planned: number }[];
};
const stats = async (userId: string | null, id: string) =>
  (await callAs<{ r: OrganisationStats }>(userId, STATS, [id]))[0].r;

beforeAll(async () => {
  const c54 = (await one<{ id: string }>("select id from committees where code = '54'")).id;
  const programId = (await one<{ id: string }>("select id from programs where slug = 'ufostreet'")).id;
  const seasonId = (await one<{ id: string }>("select id from seasons where is_current")).id;
  const classicActivity = (
    await one<{ id: string }>("select id from activities where program_id = $1 and family_id = 'classic' limit 1", [
      programId,
    ])
  ).id;
  const manager54 = await createUser();
  const outsider = await createUser();
  await db.query("insert into role_assignments (user_id, role, committee_id) values ($1, 'tournament_manager', $2)", [
    manager54,
    c54,
  ]);
  f = { manager54, outsider, c54, programId, seasonId, classicActivity };
});

describe("journal du chrono", () => {
  it("le passage en cours écrit une ligne status", async () => {
    const s = await seed();
    expect(await events(s)).toEqual([
      { kind: "status", day_index: null, slot: null, delay_minutes: null, status: "in_progress" },
    ]);
  });

  it("chaque action du chrono écrit exactement une ligne du bon type", async () => {
    const s = await seed();
    const [table] = await staff(s, "scorekeeper", ["Samir"]);
    await callAs(table, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]);
    expect(await chronoEvents(s)).toEqual([
      {
        kind: "launch",
        day_index: 1,
        slot: { kind: "round", round: 1, breakIndex: null, slotSeconds: 600 },
        delay_minutes: null,
        status: null,
      },
    ]);
    await callAs(table, "select public.live_pause($1)", [s.id]);
    await callAs(table, "select public.live_resume($1)", [s.id]);
    await callAs(table, "select public.live_stop($1)", [s.id]);
    await callAs(table, "select public.live_set_delay($1, 1, 300, $2)", [s.id, s.roundStart(2)]);
    expect((await chronoEvents(s)).slice(1)).toEqual([
      { kind: "pause", day_index: 1, slot: null, delay_minutes: null, status: null },
      { kind: "resume", day_index: 1, slot: null, delay_minutes: null, status: null },
      { kind: "stop", day_index: 1, slot: null, delay_minutes: null, status: null },
      { kind: "delay", day_index: 1, slot: null, delay_minutes: 5, status: null },
    ]);
  });

  it("sans effet (double clic, arrêt d'un créneau terminé) : aucune ligne", async () => {
    const s = await seed();
    await callAs(f.manager54, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]);
    await callAs(f.manager54, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]);
    await callAs(f.manager54, "select public.live_stop($1)", [s.id]);
    await callAs(f.manager54, "select public.live_stop($1)", [s.id]);
    expect((await chronoEvents(s)).map((e) => e.kind)).toEqual(["launch", "stop"]);
  });

  it("échec (créneau invalide, pas en cours, retard invalide, droits) : rien n'est écrit", async () => {
    const s = await seed();
    await expectRaise(callAs(f.manager54, LAUNCH, [s.id, 1, "round", 9, null, 480, 600]), "LIVE_INVALID_SLOT");
    await expectRaise(callAs(f.manager54, LAUNCH, [s.id, 1, "round", 1, null, 480, 599]), "LIVE_INVALID_SLOT");
    await expectRaise(callAs(f.manager54, "select public.live_pause($1)", [s.id]), "LIVE_NOT_RUNNING");
    await expectRaise(callAs(f.manager54, "select public.live_resume($1)", [s.id]), "LIVE_NOT_PAUSED");
    await expectRaise(callAs(f.manager54, "select public.live_stop($1)", [s.id]), "LIVE_NOT_RUNNING");
    await expectRaise(
      callAs(f.manager54, "select public.live_set_delay($1, 1, 99999, $2)", [s.id, s.roundStart(2)]),
      "DELAY_INVALID",
    );
    await expectRaise(callAs(f.outsider, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]), "FORBIDDEN");
    await expectRaise(
      callAs(f.manager54, "select public.live_launch_final($1, 1, $2)", [s.id, JSON.stringify([])]),
      "LIVE_INVALID_SLOT",
    );
    expect(await chronoEvents(s)).toEqual([]);
  });

  it("live_launch_final : une ligne launch, slot final et durée du créneau", async () => {
    const s = await seed();
    await db.query(
      "insert into final_brackets (tournament_id, category_id, seeds, prelim_ranks) values ($1, $2, $3, '{1,2}')",
      [s.id, s.catA, [s.t[1], s.t[2]]],
    );
    const fm = await one<{ id: string }>(
      `insert into final_matches (tournament_id, category_id, idx, round, stage, label, team_a, team_b, source_a, source_b)
       values ($1, $2, 0, 1, 'main', 'Finale', $3, $4, '{"kind":"seed","seed":1}', '{"kind":"seed","seed":2}')
       returning id`,
      [s.id, s.catA, s.t[1], s.t[2]],
    );
    await db.query(
      "insert into final_periods (match_id, idx, label, minutes, mode) values ($1, 0, 'Foot à 5', 6, 'score')",
      [fm.id],
    );
    await callAs(f.manager54, "select public.live_launch_final($1, 1, $2)", [
      s.id,
      JSON.stringify([{ matchId: fm.id, idx: 0 }]),
    ]);
    expect(await chronoEvents(s)).toEqual([
      {
        kind: "launch",
        day_index: 1,
        slot: { kind: "final", round: null, breakIndex: null, slotSeconds: 360 },
        delay_minutes: null,
        status: null,
      },
    ]);
  });

  it("passage en finished : ligne status ; mise à jour sans changement de statut : rien", async () => {
    const s = await seed();
    await db.query("update tournaments set name = 'Renommé' where id = $1", [s.id]);
    await db.query("update tournaments set status = 'in_progress' where id = $1", [s.id]);
    await db.query("update tournaments set status = 'finished' where id = $1", [s.id]);
    expect((await events(s)).map((e) => [e.kind, e.status])).toEqual([
      ["status", "in_progress"],
      ["status", "finished"],
    ]);
  });

  it("aucune écriture directe ; outsider et anonyme ne lisent pas live_events, le chargé oui", async () => {
    const s = await seed();
    await callAs(f.manager54, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]);
    const [table] = await staff(s, "scorekeeper", ["Samir"]);
    expect(await callAs(f.outsider, "select kind from live_events where tournament_id = $1", [s.id])).toEqual([]);
    expect(await callAs(table, "select kind from live_events where tournament_id = $1", [s.id])).toEqual([]);
    await expectDenied(callAs(null, "select kind from live_events where tournament_id = $1", [s.id]));
    expect(
      (
        await callAs<{ kind: string }>(
          f.manager54,
          "select kind from live_events where tournament_id = $1 order by id",
          [s.id],
        )
      ).map((e) => e.kind),
    ).toEqual(["status", "launch"]);
    await expectDenied(
      callAs(f.manager54, "insert into live_events (tournament_id, kind) values ($1, 'stop')", [s.id]),
    );
    await expectDenied(callAs(f.manager54, "update live_events set kind = 'stop' where tournament_id = $1", [s.id]));
    await expectDenied(callAs(f.manager54, "delete from live_events where tournament_id = $1", [s.id]));
  });
});

describe("tournament_organisation_stats", () => {
  it("anonyme, outsider et staff refusés", async () => {
    const s = await seed();
    const [table] = await staff(s, "full", ["Samir"]);
    await expectDenied(callAs(null, STATS, [s.id]));
    await expectRaise(callAs(f.outsider, STATS, [s.id]), "FORBIDDEN");
    await expectRaise(callAs(table, STATS, [s.id]), "FORBIDDEN");
  });

  it("événements dans l'ordre, staff, rencontres saisies par atelier ; afterClose null sans fin", async () => {
    const s = await seed();
    await staff(s, "scorekeeper", ["Samir", "Lou"]);
    await staff(s, "reception", ["Ana"]);
    await staff(s, "scorer", ["Retiré"], { revoked: true });
    await callAs(f.manager54, LAUNCH, [s.id, 1, "round", 1, null, 480, 600]);
    await callAs(f.manager54, "select public.live_set_delay($1, 1, -120, $2)", [s.id, s.roundStart(1)]);
    await callAs(f.manager54, SAVE, [s.m.r1w1, 0, JSON.stringify(duel(s.t[1], s.t[2], 2, 1)), null]);
    await callAs(f.manager54, SAVE, [s.m.r1w1, 1, JSON.stringify(duel(s.t[1], s.t[2], 2, 2)), "Erreur"]);
    await callAs(f.manager54, SAVE, [s.m.r2w2, 0, JSON.stringify(duel(s.t[2], s.t[4], 0, 1)), null]);

    const r = await stats(f.manager54, s.id);
    expect(r.events.map((e) => ({ ...e, at: typeof e.at }))).toEqual([
      { at: "string", kind: "status", dayIndex: null, slot: null, delayMinutes: null, status: "in_progress" },
      {
        at: "string",
        kind: "launch",
        dayIndex: 1,
        slot: { kind: "round", round: 1, breakIndex: null, slotSeconds: 600 },
        delayMinutes: null,
        status: null,
      },
      { at: "string", kind: "delay", dayIndex: 1, slot: null, delayMinutes: -2, status: null },
    ]);
    expect(Number.isNaN(Date.parse(r.events[0].at))).toBe(false);
    expect(r.corrections).toEqual({ total: 1, afterClose: null });
    expect(r.staffCount).toBe(3);
    expect(r.resultsByWorkshop).toEqual([
      { workshopId: s.w1, label: "Foot", entered: 1, planned: 3 },
      { workshopId: s.w2, label: "Basket", entered: 1, planned: 3 },
    ]);
  });

  it("afterClose compte les corrections faites après le dernier passage en finished", async () => {
    const s = await seed();
    await callAs(f.manager54, SAVE, [s.m.r1w1, 0, JSON.stringify(duel(s.t[1], s.t[2], 2, 1)), null]);
    await callAs(f.manager54, SAVE, [s.m.r1w1, 1, JSON.stringify(duel(s.t[1], s.t[2], 3, 1)), "Erreur"]);
    await db.query("update tournaments set status = 'finished' where id = $1", [s.id]);
    expect((await stats(f.manager54, s.id)).corrections).toEqual({ total: 1, afterClose: 0 });
    await callAs(f.manager54, "select public.correct_closed_match_result($1, $2, $3, $4)", [
      s.m.r1w1,
      2,
      JSON.stringify(duel(s.t[1], s.t[2], 4, 1)),
      "Feuille de match",
    ]);
    expect((await stats(f.manager54, s.id)).corrections).toEqual({ total: 2, afterClose: 1 });
  });

  it("tournoi sans action ni rencontre : listes vides, zéros", async () => {
    const s = await seed();
    await db.query("delete from live_events where tournament_id = $1", [s.id]);
    const r = await stats(f.manager54, s.id);
    expect(r).toMatchObject({ events: [], corrections: { total: 0, afterClose: null }, staffCount: 0 });
  });
});

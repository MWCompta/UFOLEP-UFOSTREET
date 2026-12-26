import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
const handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const tables: Record<string, unknown> = {};

/** Requête simulée : select / eq chaînables, `maybeSingle` ou attente directe (liste). */
function query(table: string) {
  const rows = tables[table];
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async (): Promise<Reply> => ({ data: Array.isArray(rows) ? (rows[0] ?? null) : rows, error: null }),
    then: (resolve: (r: Reply) => unknown) => resolve({ data: rows, error: null }),
  };
  return chain;
}

const supabase = {
  rpc: vi.fn(async (name: string, args: Record<string, unknown>): Promise<Reply> => {
    const h = handlers[name];
    if (!h) throw new Error(`RPC inattendue : ${name}`);
    return h(args);
  }),
  from: vi.fn((table: string) => query(table)),
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { saveMatchResult, declareDayForfeit } = await import("@/app/(tournoi)/staff/saisie/actions");
const { revalidatePath } = await import("next/cache");
const { buildEntryMatches, arrangeMatches, applyLive } = await import("@/lib/results/load");
const { snapshot } = await import("../fixtures/ranking-snapshot");

const T = "00000000-0000-4000-8000-000000000001";
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const C = "00000000-0000-4000-8000-0000000000c3";
const M1 = "00000000-0000-4000-8000-000000000011";
const M2 = "00000000-0000-4000-8000-000000000012";
const M3 = "00000000-0000-4000-8000-000000000013";
const W_DUEL = "00000000-0000-4000-8000-0000000000d1";
const W_RANK = "00000000-0000-4000-8000-0000000000d2";
const CAT = "00000000-0000-4000-8000-0000000000ca";

const match = (matchId: string, workshopId: string, teamIds: string[], round: number) => ({
  matchId,
  phase: "rotation",
  round,
  breakIndex: null,
  workshopId,
  categoryId: CAT,
  teamIds,
});

function staffPayload(results: unknown[] = []) {
  return {
    results,
    story: [],
    teamStatus: {},
    forfeitSince: {},
    draws: {},
    forfeits: [],
    classicWorkshopIds: [],
    tieBreakers: ["points"],
    matches: [match(M1, W_DUEL, [A, B], 2), match(M2, W_RANK, [A, B, C], 3), match(M3, W_DUEL, [C, A], 4)],
    breaks: [],
    corrections: [],
    cardsLeft: {},
  };
}

const nulls = { success: null, place: null, winner: null, card: null, coachDuelWon: null };

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(handlers)) delete handlers[k];
  handlers.staff_results = () => ({ data: staffPayload(), error: null });
  handlers.save_match_result = () => ({ data: 1, error: null });
  tables.tournaments = {
    status: "in_progress",
    event_type: "rdv",
    settings: {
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
      // Pas de forfeitScore ni scoringBy : défauts du schéma (3, « scorers »).
      tieBreakers: ["points"],
    },
  };
  tables.workshops = [
    { id: W_DUEL, rule: { type: "versus", win: 4, draw: 2, loss: 2 } },
    { id: W_RANK, rule: { type: "ranking", places: [6, 4, 3], others: 2 } },
  ];
});

const saveCalls = () => supabase.rpc.mock.calls.filter(([name]) => name === "save_match_result");

describe("saveMatchResult", () => {
  it("duel 7–5 : points 4 / 2 et issues calculés, RPC appelée avec la version lue", async () => {
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: A, score: 7 },
        { teamId: B, score: 5 },
      ],
    });
    expect(r).toEqual({ ok: true, version: 1 });
    expect(saveCalls()).toHaveLength(1);
    expect(saveCalls()[0][1]).toEqual({
      p_match_id: M1,
      p_expected_version: 0,
      p_reason: null,
      p_teams: [
        { teamId: A, score: 7, forfeit: false, points: 4, outcome: "win", goalsFor: 7, goalsAgainst: 5, ...nulls },
        { teamId: B, score: 5, forfeit: false, points: 2, outcome: "loss", goalsFor: 5, goalsAgainst: 7, ...nulls },
      ],
    });
  });

  it("équipes envoyées dans un autre ordre : remises dans l'ordre de la rencontre", async () => {
    await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: B, score: 5 },
        { teamId: A, score: 7 },
      ],
    });
    const teams = saveCalls()[0][1].p_teams as { teamId: string; points: number }[];
    expect(teams.map((t) => [t.teamId, t.points])).toEqual([
      [A, 4],
      [B, 2],
    ]);
  });

  it("conflit de version : résultat actuel renvoyé", async () => {
    const current = {
      matchId: M1,
      phase: "rotation",
      round: 2,
      breakIndex: null,
      workshopId: W_DUEL,
      categoryId: CAT,
      updatedAt: "2026-06-20T09:05:00+00:00",
      version: 2,
      enteredBy: "Léa",
      enteredAt: "2026-06-20T09:04:00+00:00",
      teams: [
        { teamId: A, score: 3, points: 2, outcome: "loss", goalsFor: 3, goalsAgainst: 4, forfeit: false, ...nulls },
        { teamId: B, score: 4, points: 4, outcome: "win", goalsFor: 4, goalsAgainst: 3, forfeit: false, ...nulls },
      ],
    };
    let reads = 0;
    handlers.staff_results = () => ({ data: staffPayload(reads++ === 0 ? [] : [current]), error: null });
    handlers.save_match_result = () => ({ data: null, error: { code: "P0001", message: "RESULT_VERSION_CONFLICT" } });
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 1,
      entries: [
        { teamId: A, score: 7 },
        { teamId: B, score: 5 },
      ],
    });
    expect(r).toMatchObject({ ok: false, code: "RESULT_VERSION_CONFLICT", current: { version: 2, enteredBy: "Léa" } });
    expect(r.ok === false && r.message).toContain("modifié entre-temps");
  });

  it("saisie incomplète : RESULT_INCOMPLETE sans appel à save_match_result", async () => {
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [{ teamId: A, score: 7 }, { teamId: B }],
    });
    expect(r).toMatchObject({ ok: false, code: "RESULT_INCOMPLETE" });
    expect(saveCalls()).toHaveLength(0);
  });

  it("équipes différentes de la rencontre : RESULT_TEAMS_MISMATCH sans appel", async () => {
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: A, score: 7 },
        { teamId: C, score: 5 },
      ],
    });
    expect(r).toMatchObject({ ok: false, code: "RESULT_TEAMS_MISMATCH" });
    expect(saveCalls()).toHaveLength(0);
  });

  it("carte Double point (gagnant), duel des coachs gagné, motif transmis ; carte d'une équipe forfait ignorée", async () => {
    await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 3,
      reason: "  Feuille corrigée ",
      entries: [
        { teamId: A, score: 7, card: "double_point" },
        { teamId: B, score: 5, card: "coach_duel", coachDuelWon: true },
      ],
    });
    const call = saveCalls()[0][1];
    expect(call.p_reason).toBe("Feuille corrigée");
    expect(call.p_expected_version).toBe(3);
    expect(call.p_teams).toMatchObject([
      { teamId: A, points: 8, card: "double_point", coachDuelWon: null },
      { teamId: B, points: 2, card: "coach_duel", coachDuelWon: true },
    ]);

    await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: A, forfeit: true, card: "cheh" },
        { teamId: B, score: 7, card: "double_point" },
      ],
    });
    expect(saveCalls()[1][1].p_teams).toMatchObject([
      { teamId: A, forfeit: true, card: null, points: 0, outcome: "loss", goalsFor: 0, goalsAgainst: 3, score: null },
      {
        teamId: B,
        forfeit: false,
        card: "double_point",
        points: 8,
        outcome: "win",
        goalsFor: 3,
        goalsAgainst: 0,
        score: null,
      },
    ]);
  });

  it("rencontre absente du tournoi indiqué : FORBIDDEN sans appel à save_match_result", async () => {
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: "00000000-0000-4000-8000-0000000000ff",
      expectedVersion: 0,
      entries: [
        { teamId: A, score: 7 },
        { teamId: B, score: 5 },
      ],
    });
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(saveCalls()).toHaveLength(0);
  });

  it("réglages du tournoi illisibles : INVALID_SETTINGS sans appel (aucun réglage de repli)", async () => {
    tables.tournaments = { status: "in_progress", settings: { forfeitPoints: "x" } };
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: A, score: 7 },
        { teamId: B, score: 5 },
      ],
    });
    expect(r).toMatchObject({ ok: false, code: "INVALID_SETTINGS" });
    expect(saveCalls()).toHaveLength(0);
  });

  it("classement (passages) : places converties en points", async () => {
    await saveMatchResult({
      tournamentId: T,
      matchId: M2,
      expectedVersion: 0,
      entries: [
        { teamId: A, place: 2 },
        { teamId: B, place: 1 },
        { teamId: C, place: 2 },
      ],
    });
    expect(saveCalls()[0][1].p_teams).toMatchObject([
      { teamId: A, place: 2, points: 4, outcome: "none", score: null, winner: null },
      { teamId: B, place: 1, points: 6, outcome: "win" },
      { teamId: C, place: 2, points: 4, outcome: "none" },
    ]);
  });

  it("aucun re-rendu de l'écran dans la requête d'enregistrement (pas de revalidatePath)", async () => {
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 0,
      entries: [
        { teamId: A, score: 1, card: "cheh" },
        { teamId: B, score: 0 },
      ],
    });
    expect(r).toEqual({ ok: true, version: 1 });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("erreur de la base traduite ; entrée mal formée refusée sans appel", async () => {
    handlers.save_match_result = () => ({ data: null, error: { code: "P0001", message: "REASON_REQUIRED" } });
    const r = await saveMatchResult({
      tournamentId: T,
      matchId: M1,
      expectedVersion: 1,
      entries: [
        { teamId: A, score: 1 },
        { teamId: B, score: 0 },
      ],
    });
    expect(r).toMatchObject({ ok: false, code: "REASON_REQUIRED" });
    expect(r.ok === false && r.message).toContain("motif");

    vi.clearAllMocks();
    const bad = await saveMatchResult({
      tournamentId: "x",
      matchId: M1,
      expectedVersion: 0,
      entries: [],
    });
    expect(bad).toMatchObject({ ok: false, code: "RESULT_INVALID" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

describe("declareDayForfeit", () => {
  it("duels à venir : forfait + adversaire vainqueur forfeitScore–0 ; autres rencontres laissées pré-cochées", async () => {
    handlers.declare_day_forfeit = () => ({ data: [M1, M2, M3], error: null });
    const r = await declareDayForfeit(T, A);
    expect(r).toEqual({ ok: true, matchIds: [M1, M2, M3], saved: 2, failed: 0, closed: 0 });
    expect(supabase.rpc).toHaveBeenCalledWith("declare_day_forfeit", { p_team_id: A });
    const calls = saveCalls().map(([, args]) => args);
    expect(calls.map((c) => c.p_match_id)).toEqual([M1, M3]);
    expect(calls[0]).toMatchObject({
      p_expected_version: 0,
      p_teams: [
        { teamId: A, forfeit: true, points: 0, outcome: "loss", goalsFor: 0, goalsAgainst: 3 },
        { teamId: B, forfeit: false, points: 4, outcome: "win", goalsFor: 3, goalsAgainst: 0, score: null },
      ],
    });
    expect(calls[1].p_teams).toMatchObject([
      { teamId: C, forfeit: false, points: 4, goalsFor: 3 },
      { teamId: A, forfeit: true, points: 0 },
    ]);
  });

  it("adversaire déjà forfait sur ce duel : double forfait", async () => {
    handlers.declare_day_forfeit = () => ({ data: [M1], error: null });
    handlers.staff_results = () => ({
      data: { ...staffPayload(), forfeits: [{ matchId: M1, teamId: B }] },
      error: null,
    });
    await declareDayForfeit(T, A);
    expect(saveCalls()[0][1].p_teams).toMatchObject([
      { teamId: A, forfeit: true, points: 0, goalsFor: null },
      { teamId: B, forfeit: true, points: 0, goalsFor: null },
    ]);
  });

  it("duel déjà gagné sur forfait de l'adversaire : réenregistré en double forfait sur la version lue", async () => {
    // M1 (A–B) : B déjà forfait, A vainqueur 3–0 (version 2). A déclarée forfait à son tour.
    const stored = (teamId: string, forfeit: boolean) => ({
      teamId,
      score: null,
      points: forfeit ? 0 : 4,
      outcome: forfeit ? "loss" : "win",
      goalsFor: forfeit ? 0 : 3,
      goalsAgainst: forfeit ? 3 : 0,
      forfeit,
      ...nulls,
    });
    const result = (matchId: string, teams: unknown[], version: number) => ({
      matchId,
      phase: "rotation",
      round: 2,
      breakIndex: null,
      workshopId: W_DUEL,
      categoryId: CAT,
      updatedAt: "2030-06-20T07:05:00+00:00",
      version,
      enteredBy: "Léa",
      enteredAt: "2030-06-20T07:04:00+00:00",
      teams,
    });
    handlers.staff_results = () => ({
      data: staffPayload([
        result(M1, [stored(A, false), stored(B, true)], 2),
        // M3 (C–A) saisi normalement (aucun forfait) : jamais touché, même renvoyé.
        result(M3, [stored(C, false), { ...stored(A, false), points: 2, outcome: "loss" }], 1),
      ]),
      error: null,
    });
    handlers.declare_day_forfeit = () => ({ data: [M1, M3], error: null });
    handlers.save_match_result = () => ({ data: 3, error: null });
    expect(await declareDayForfeit(T, A)).toMatchObject({ ok: true, saved: 1, failed: 0 });
    const calls = saveCalls().map(([, args]) => args);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      p_match_id: M1,
      p_expected_version: 2,
      p_reason: null,
      p_teams: [
        { teamId: A, forfeit: true, points: 0, goalsFor: null, goalsAgainst: null },
        { teamId: B, forfeit: true, points: 0, goalsFor: null, goalsAgainst: null },
      ],
    });
  });

  it("saisie fermée : arrêt au premier refus qui vaudrait pour tous les duels", async () => {
    handlers.declare_day_forfeit = () => ({ data: [M1, M3], error: null });
    handlers.save_match_result = () => ({ data: null, error: { code: "P0001", message: "RESULTS_CLOSED" } });
    expect(await declareDayForfeit(T, A)).toMatchObject({ ok: true, saved: 0, failed: 1 });
    expect(saveCalls()).toHaveLength(1);
  });

  it("duel sur un atelier fermé : compté à part, pas en échec, les autres duels continuent", async () => {
    handlers.declare_day_forfeit = () => ({ data: [M1, M3], error: null });
    handlers.save_match_result = (args) =>
      args.p_match_id === M1
        ? { data: null, error: { code: "P0001", message: "WORKSHOP_CLOSED" } }
        : { data: 1, error: null };
    expect(await declareDayForfeit(T, A)).toMatchObject({ ok: true, saved: 1, failed: 0, closed: 1 });
    expect(saveCalls()).toHaveLength(2);
  });

  it("refus de la base : code traduit, aucune saisie", async () => {
    handlers.declare_day_forfeit = () => ({ data: null, error: { code: "P0001", message: "FORBIDDEN" } });
    expect(await declareDayForfeit(T, A)).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(saveCalls()).toHaveLength(0);
  });
});

describe("écran de saisie : rencontres reliées à l'instantané et ordre", () => {
  const sm = (matchId: string, round: number | null, teamIds: string[]) => ({
    matchId,
    phase: (round === null ? "rupture" : "rotation") as "rotation" | "rupture",
    round,
    breakIndex: round === null ? 0 : null,
    workshopId: round === null ? "wr" : "w1",
    groupId: "cA",
    teamIds,
  });
  const ctx = {
    status: "in_progress" as const,
    scoringBy: "scorers" as const,
    settings: { forfeitPoints: 0, forfeitScore: 3, coachCards: true },
    rules: new Map([
      ["w1", { type: "versus" as const, win: 4, draw: 2, loss: 2 }],
      ["wr", { type: "versus" as const, win: 4, draw: 2, loss: 2 }],
    ]),
    staff: {
      ...staffPayload(),
      matches: [
        sm("m1", 1, ["t1", "t2"]),
        sm("m2", 2, ["t3", "t1"]),
        sm("m3", 3, ["t1", "t4"]),
        sm("mr", null, ["t1", "t4"]),
      ],
      forfeits: [{ matchId: "m3", teamId: "t4" }],
      cardsLeft: { t1: ["cheh" as const], t3: [] },
      results: [
        {
          matchId: "m1",
          phase: "rotation" as const,
          round: 1,
          breakIndex: null,
          workshopId: "w1",
          groupId: "cA",
          updatedAt: "2026-06-20T07:05:00+00:00",
          version: 2,
          enteredBy: "Léa",
          enteredAt: "2026-06-20T07:04:00+00:00",
          teams: [],
        },
      ],
    },
  };
  const matches = buildEntryMatches(snapshot, ctx as never);

  it("horaires, délai, libellés, résultat actuel, forfaits pré-cochés, cartes restantes", () => {
    const m2 = matches.find((m) => m.matchId === "m2")!;
    expect(m2).toMatchObject({
      slotLabel: "Tour 2",
      start: "2026-06-20T09:10:00+02:00",
      end: "2026-06-20T09:20:00+02:00",
      deadline: "2026-06-20T09:20:00+02:00",
      workshopLabel: "Atelier w1",
      categoryLabel: "11-14 ans",
      current: null,
      forfeitTeamIds: [],
    });
    expect(m2.teams).toEqual([
      { teamId: "t3", label: "n° 3 Équipe 3", cardsLeft: [] },
      { teamId: "t1", label: "n° 1 Équipe 1", cardsLeft: ["cheh"] },
    ]);
    expect(matches.find((m) => m.matchId === "m1")!.current).toMatchObject({ version: 2, enteredBy: "Léa" });
    expect(matches.find((m) => m.matchId === "m3")!.forfeitTeamIds).toEqual(["t4"]);
    expect(matches.find((m) => m.matchId === "mr")).toMatchObject({
      slotLabel: "Duels",
      deadline: "2026-06-20T10:05:00+02:00",
    });
  });

  it("tour en cours en tête, précédents (récent d'abord), puis à venir", () => {
    const r = arrangeMatches(matches, snapshot, new Date("2026-06-20T09:15:00+02:00"));
    expect(r.current.map((m) => m.matchId)).toEqual(["m2"]);
    expect(r.previous.map((m) => m.matchId)).toEqual(["m1"]);
    expect(r.upcoming.map((m) => m.matchId)).toEqual(["m3", "mr"]);
  });

  it("retard du jour (Review Focus 3) : délais et tour en cours suivent le planning décalé ; ateliers fermés lus", () => {
    // Retard de 10 min à partir du tour 2 (09:10) : le délai du tour 1 (début du tour 2) bouge aussi.
    const live = {
      tournamentId: "x",
      serverNow: "2026-06-20T07:25:00Z",
      state: {
        status: "running",
        slot: { dayIndex: 1, kind: "round", round: 2, breakIndex: null },
        startedAt: "2026-06-20T07:20:00Z",
        pausedAt: null,
        pausedSeconds: 0,
        playSeconds: 600,
        slotSeconds: 600,
      },
      launched: [{ dayIndex: 1, kind: "round", round: 2, breakIndex: null }],
      delays: [{ dayIndex: 1, seconds: 600, fromStart: "2026-06-20T09:10:00+02:00" }],
      closedWorkshopIds: ["w1"],
      screen: { mode: "rotation", announcement: null },
    };
    const applied = applyLive(snapshot, live);
    expect(applied.closedWorkshopIds).toEqual(["w1"]);
    const shifted = buildEntryMatches(applied.snapshot, ctx as never);
    const at = (id: string) => shifted.find((m) => m.matchId === id)!;
    expect(Date.parse(at("m1").deadline!)).toBe(Date.parse("2026-06-20T09:20:00+02:00"));
    expect(Date.parse(at("m2").deadline!)).toBe(Date.parse("2026-06-20T09:30:00+02:00"));
    expect(Date.parse(at("m2").start!)).toBe(Date.parse("2026-06-20T09:20:00+02:00"));
    // 09:25 : le tour 2 décalé (09:20-09:30) est en cours, plus le tour 3 prévu.
    const r = arrangeMatches(shifted, applied.snapshot, new Date("2026-06-20T09:25:00+02:00"));
    expect(r.current.map((m) => m.matchId)).toEqual(["m2"]);
    // Déroulé illisible : planning tel quel, aucun atelier fermé.
    expect(applyLive(snapshot, null)).toEqual({ snapshot, closedWorkshopIds: [] });
  });

  it("pendant un bloc rupture : la rencontre du bloc est en tête", () => {
    const r = arrangeMatches(matches, snapshot, new Date("2026-06-20T09:40:00+02:00"));
    expect(r.current.map((m) => m.matchId)).toEqual(["mr"]);
    expect(r.previous.map((m) => m.matchId)).toEqual(["m3", "m2", "m1"]);
  });
});

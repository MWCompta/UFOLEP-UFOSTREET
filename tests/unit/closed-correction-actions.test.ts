import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/domain/tournament/settings";
import type { EntryInput } from "@/lib/results/save";

// Correction avec motif après la fin du tournoi (spec module 6a § 5.4) : actions de l'onglet Résultats.

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
const handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const tables: Record<string, Reply> = {};

const supabase = {
  rpc: vi.fn(async (name: string, args: Record<string, unknown>): Promise<Reply> => {
    const h = handlers[name];
    if (!h) throw new Error(`RPC inattendue : ${name}`);
    return h(args);
  }),
  from: vi.fn((table: string) => {
    const reply = () => tables[table] ?? { data: null, error: null };
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => reply(),
      then: (resolve: (r: Reply) => unknown) => resolve(reply()),
    };
    return chain;
  }),
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = id(1);
const M = id(2);
const W = id(3);
const A = id(10);
const B = id(11);

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));
const requireTournamentManager = vi.fn(async (tournamentId: string) => ({ user: {}, tournament: { id: tournamentId, slug: "rdv" } }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager }));
const storeTrophies = vi.fn(async (): Promise<{ ok: true } | { ok: false; code: string }> => ({ ok: true }));
vi.mock("@/lib/gamification/store", () => ({ storeTrophies }));

const { correctClosedMatch, correctClosedFinalPeriod, correctClosedFinalForfeit } = await import(
  "@/app/(tournoi)/espace/tournois/[id]/resultats/actions"
);

const calls = (name: string) => supabase.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);
const p0001 = (message: string) => ({ data: null, error: { code: "P0001", message } });

/** Rencontre A–B (duel) ; résultat enregistré : A gagne 2–1 avec la carte « coach_duel » (duel des coachs gagné). */
function staffResults(stored: { card: string | null; coachDuelWon: boolean | null } | null) {
  const team = (teamId: string, score: number, points: number, outcome: string, extra = {}) => ({
    teamId,
    score,
    points,
    outcome,
    goalsFor: score,
    goalsAgainst: 3 - score,
    forfeit: false,
    card: null,
    success: null,
    place: null,
    winner: null,
    coachDuelWon: null,
    ...extra,
  });
  return {
    matches: [{ matchId: M, phase: "rotation", round: 1, breakIndex: null, workshopId: W, groupId: id(4), teamIds: [A, B] }],
    forfeits: [],
    results: stored
      ? [
          {
            matchId: M,
            phase: "rotation",
            round: 1,
            breakIndex: null,
            workshopId: W,
            groupId: id(4),
            updatedAt: "2026-12-23T10:00:00Z",
            version: 1,
            enteredBy: "Samir",
            enteredAt: "2026-12-23T10:00:00Z",
            teams: [team(A, 2, 4, "win", stored), team(B, 1, 1, "loss")],
          },
        ]
      : [],
  };
}

function setup(stored: Parameters<typeof staffResults>[0]) {
  handlers.staff_results = () => ({ data: staffResults(stored), error: null });
  handlers.correct_closed_match_result = () => ({ data: 2, error: null });
  tables.tournaments = { data: { status: "finished", settings: { ...defaultSettings("rdv"), coachCards: true } }, error: null };
  tables.workshops = { data: [{ id: W, rule: { type: "versus", win: 4, draw: 2, loss: 1 } }], error: null };
}

const input = (entries: EntryInput[], reason?: string) => ({ tournamentId: T, matchId: M, expectedVersion: 1, entries, reason });

beforeEach(() => {
  supabase.rpc.mockClear();
  requireTournamentManager.mockClear();
  storeTrophies.mockClear();
  for (const k of Object.keys(handlers)) delete handlers[k];
  for (const k of Object.keys(tables)) delete tables[k];
});

describe("correctClosedMatch", () => {
  it("motif vide : CORRECTION_REASON_REQUIRED sans appel", async () => {
    setup(null);
    for (const reason of [undefined, "", "   "]) {
      const r = await correctClosedMatch(input([{ teamId: A, score: 1 }, { teamId: B, score: 0 }], reason));
      expect(r).toMatchObject({ ok: false, code: "CORRECTION_REASON_REQUIRED", message: "Indiquez le motif de la correction." });
    }
    expect(calls("correct_closed_match_result")).toEqual([]);
    expect(requireTournamentManager).toHaveBeenCalledWith(T);
  });

  it("cartes coachs reprises telles qu'enregistrées (issue du duel comprise), motif rogné", async () => {
    setup({ card: "coach_duel", coachDuelWon: true });
    // Le navigateur envoie une autre carte, une issue différente : ignorées.
    const r = await correctClosedMatch(
      input(
        [
          { teamId: A, score: 0, card: "cheh", coachDuelWon: false },
          { teamId: B, score: 3, card: "double_point" },
        ],
        " Erreur de saisie ",
      ),
    );
    expect(r).toEqual({ ok: true, version: 2 });
    const [args] = calls("correct_closed_match_result");
    expect(args.p_match_id).toBe(M);
    expect(args.p_expected_version).toBe(1);
    expect(args.p_reason).toBe("Erreur de saisie");
    const teams = args.p_teams as { teamId: string; score: number; card: string | null; coachDuelWon: boolean | null }[];
    expect(teams.map(({ teamId, score, card, coachDuelWon }) => ({ teamId, score, card, coachDuelWon }))).toEqual([
      { teamId: A, score: 0, card: "coach_duel", coachDuelWon: true },
      { teamId: B, score: 3, card: null, coachDuelWon: null },
    ]);
    expect(calls("save_match_result")).toEqual([]);
  });

  it("issue du duel enregistrée à null : renvoyée à null (comparaison stricte en base)", async () => {
    setup({ card: "coach_duel", coachDuelWon: null });
    await correctClosedMatch(input([{ teamId: A, score: 2 }, { teamId: B, score: 2 }], "Erreur"));
    const teams = calls("correct_closed_match_result")[0].p_teams as { card: string | null; coachDuelWon: boolean | null }[];
    expect(teams[0]).toMatchObject({ card: "coach_duel", coachDuelWon: null });
  });

  it("rencontre sans résultat : aucune carte envoyée ; refus de la base traduit", async () => {
    setup(null);
    handlers.correct_closed_match_result = () => p0001("CATEGORY_QUALIFIED");
    const r = await correctClosedMatch(input([{ teamId: A, score: 1, card: "cheh" }, { teamId: B, score: 0 }], "Feuille"));
    expect(r).toMatchObject({ ok: false, code: "CATEGORY_QUALIFIED" });
    const teams = calls("correct_closed_match_result")[0].p_teams as { card: string | null }[];
    expect(teams.map((t) => t.card)).toEqual([null, null]);
  });
});

describe("trophées après correction", () => {
  const entries = [{ teamId: A, score: 1 }, { teamId: B, score: 0 }];

  it("correction réussie : trophées recalculés ; leur échec n'annule pas la correction", async () => {
    setup(null);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    storeTrophies.mockResolvedValueOnce({ ok: false, code: "READ_ERROR" });
    expect(await correctClosedMatch(input(entries, "Feuille"))).toEqual({ ok: true, version: 2 });
    expect(storeTrophies).toHaveBeenCalledWith(T, "rdv");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("correction refusée : trophées inchangés", async () => {
    setup(null);
    handlers.correct_closed_match_result = () => p0001("CATEGORY_QUALIFIED");
    await correctClosedMatch(input(entries, "Feuille"));
    expect(storeTrophies).not.toHaveBeenCalled();
  });
});

describe("correctClosedFinalPeriod / correctClosedFinalForfeit", () => {
  it("période : correct_closed_final_period avec le motif ; motif vide ou effacement refusés sans appel", async () => {
    handlers.correct_closed_final_period = () => ({ data: null, error: null });
    const base = { matchId: M, idx: 0, scoreA: 4, scoreB: 1, winnerSide: null, reason: " Erreur " };
    expect(await correctClosedFinalPeriod(T, base)).toEqual({ ok: true });
    expect(calls("correct_closed_final_period")).toEqual([
      { p_match_id: M, p_idx: 0, p_score_a: 4, p_score_b: 1, p_winner_side: null, p_reason: "Erreur" },
    ]);
    expect(await correctClosedFinalPeriod(T, { ...base, reason: " " })).toMatchObject({
      ok: false,
      code: "CORRECTION_REASON_REQUIRED",
    });
    expect(await correctClosedFinalPeriod(T, { ...base, scoreA: null, scoreB: null })).toMatchObject({
      ok: false,
      code: "INVALID_FORM",
    });
    expect(calls("correct_closed_final_period")).toHaveLength(1);
    expect(requireTournamentManager).toHaveBeenCalledWith(T);
  });

  it("forfait : correct_closed_final_forfeit ; refus de la base traduit", async () => {
    handlers.correct_closed_final_forfeit = () => p0001("CORRECTION_NOT_FINISHED");
    const r = await correctClosedFinalForfeit(T, { matchId: M, teamId: A, reason: "Forfait oublié" });
    expect(r).toMatchObject({ ok: false, code: "CORRECTION_NOT_FINISHED" });
    expect(calls("correct_closed_final_forfeit")).toEqual([{ p_match_id: M, p_team_id: A, p_reason: "Forfait oublié" }]);
    expect(await correctClosedFinalForfeit(T, { matchId: M, teamId: A, reason: "" })).toMatchObject({
      code: "CORRECTION_REASON_REQUIRED",
    });
  });
});

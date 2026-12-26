import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildBracket } from "@/domain/finals/bracket";
import { qualificationRanking, type StandingRow } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import { DEFAULT_FINALS, type FinalsConfig } from "@/domain/tournament/finals";
import type { PublicFinalMatch, PublicFinalPeriod, PublicFinals, PublicFinalsCategory } from "@/lib/finals/schemas";
import {
  defaultFinalSeries,
  finalCandidateLabel,
  finalLaunchDay,
  finalPeriodCandidates,
  qualificationOrder,
  sharesTeam,
} from "@/lib/finals/views";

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
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => tables[table] ?? { data: null, error: null },
    };
    return chain;
  }),
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { qualifyCategory, savePeriod, finishMatch, forfeitFinal, launchFinalPeriods, reopenFinal, setMatchPeriods } =
  await import("@/app/(tournoi)/staff/table/finals-actions");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = id(1);
const CAT = id(2);
const M = id(3);
const team = (n: number) => id(100 + n);
const p0001 = (message: string) => ({ data: null, error: { code: "P0001", message } });
const calls = (name: string) => supabase.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

// ---------------------------------------------------------------------------
// Constructeurs de phase finale lue (public_finals)
// ---------------------------------------------------------------------------

const period = (idx: number, p: Partial<PublicFinalPeriod> = {}): PublicFinalPeriod => ({
  idx,
  label: "Foot à 5",
  workshopId: null,
  minutes: 6,
  mode: "score",
  extra: false,
  scoreA: null,
  scoreB: null,
  winnerSide: null,
  launchedAt: null,
  entered: false,
  ...p,
});
const entered = (idx: number, a: number, b: number, p: Partial<PublicFinalPeriod> = {}) =>
  period(idx, { scoreA: a, scoreB: b, entered: true, launchedAt: "2026-12-23T10:00:00Z", ...p });

const match = (m: Partial<PublicFinalMatch> & Pick<PublicFinalMatch, "id" | "idx" | "round">): PublicFinalMatch => ({
  stage: "main",
  label: `Rencontre ${m.idx}`,
  teamA: null,
  teamB: null,
  sourceA: { kind: "seed", seed: 1 },
  sourceB: { kind: "seed", seed: 2 },
  places: null,
  winner: null,
  decidedBy: null,
  forfeitTeam: null,
  shootoutA: null,
  shootoutB: null,
  done: false,
  periods: [period(0), period(1)],
  ...m,
});

const finalsOf = (categories: PublicFinalsCategory[]): PublicFinals => ({
  seeding: "ranking",
  versus: { win: 4, draw: 2, loss: 2, tieCountsAsWin: false },
  groups: [],
  categories,
});

/** Catégorie c1 : demi-finales à jouer (aucune période lancée), finale et petite finale en attente. */
const freshSemis: PublicFinalsCategory = {
  categoryId: "c1",
  unitId: "c1",
  label: "11-14 ans",
  seeds: [1, 2, 3, 4].map((seed) => ({ seed, teamId: `a${seed}`, prelimRank: seed, categoryId: "c1" })),
  matches: [
    match({ id: "s1", idx: 0, round: 1, teamA: "a1", teamB: "a4" }),
    match({ id: "s2", idx: 1, round: 1, teamA: "a2", teamB: "a3" }),
    match({ id: "f", idx: 2, round: 2, sourceA: { kind: "winner", match: 0 }, sourceB: { kind: "winner", match: 1 } }),
    match({ id: "p", idx: 3, round: 2, stage: "third" }),
  ],
};

/** Catégorie c2 : demi-finales terminées, finale à sa 2e période, petite finale en prolongation à lancer. */
const finalRound: PublicFinalsCategory = {
  categoryId: "c2",
  unitId: "c2",
  label: "15-17 ans",
  seeds: [1, 2, 3, 4].map((seed) => ({ seed, teamId: `b${seed}`, prelimRank: seed, categoryId: "c2" })),
  matches: [
    match({
      id: "t1",
      idx: 0,
      round: 1,
      teamA: "b1",
      teamB: "b4",
      winner: "b1",
      done: true,
      periods: [entered(0, 2, 0), entered(1, 1, 1)],
    }),
    match({
      id: "t2",
      idx: 1,
      round: 1,
      teamA: "b2",
      teamB: "b3",
      winner: "b2",
      done: true,
      periods: [entered(0, 1, 0), entered(1, 0, 0)],
    }),
    match({
      id: "tf",
      idx: 2,
      round: 2,
      teamA: "b1",
      teamB: "b2",
      periods: [entered(0, 1, 0, { mode: "winner_point" }), period(1, { launchedAt: "2026-12-23T11:00:00Z" }), period(2)],
    }),
    match({
      id: "tp",
      idx: 3,
      round: 2,
      stage: "third",
      teamA: "b4",
      teamB: "b3",
      periods: [entered(0, 1, 1), entered(1, 2, 2), period(2, { extra: true, label: "Prolongation", minutes: 3 })],
    }),
  ],
};

describe("defaultFinalSeries", () => {
  it("prend le tour le moins avancé de chaque catégorie, prochaine période non saisie jamais lancée", () => {
    expect(defaultFinalSeries(finalsOf([freshSemis, finalRound]))).toEqual([
      { matchId: "s1", idx: 0 },
      { matchId: "s2", idx: 0 },
      // Finale : période 2 lancée, pas saisie → à relancer seulement si la table la coche.
      // Prolongation ajoutée = période suivante.
      { matchId: "tp", idx: 2 },
    ]);
  });

  it("prochaine période = plus petit indice non saisi ; déjà lancée : relance (« Relancer la période N »)", () => {
    const c = finalPeriodCandidates(finalsOf([finalRound]));
    expect(c.map(({ matchId, idx, relaunch }) => ({ matchId, idx, relaunch }))).toEqual([
      { matchId: "tf", idx: 1, relaunch: true },
      { matchId: "tp", idx: 2, relaunch: false },
    ]);
    expect(c[0].launchedAt).toBe("2026-12-23T11:00:00Z");
    expect(c.map(finalCandidateLabel)).toEqual(["Relancer la période 2", "Période 3"]);
  });

  it("exclut les rencontres terminées ou pas prêtes ; toutes les périodes lancées : relance de la première non saisie", () => {
    const cat = structuredClone(freshSemis);
    cat.matches[0] = { ...cat.matches[0], done: true, winner: "a1", periods: [entered(0, 1, 0), entered(1, 1, 0)] };
    // Toutes les périodes de s2 sont lancées, aucune saisie : la période 1 se relance (chrono arrêté).
    cat.matches[1] = {
      ...cat.matches[1],
      periods: [period(0, { launchedAt: "x" }), period(1, { launchedAt: "y" })],
    };
    expect(defaultFinalSeries(finalsOf([cat]))).toEqual([]);
    expect(finalPeriodCandidates(finalsOf([cat])).map(({ matchId, idx, relaunch }) => ({ matchId, idx, relaunch }))).toEqual([
      { matchId: "s2", idx: 0, relaunch: true },
    ]);
  });

  it("une relance en cours du tour retient le tour : la rencontre du tour suivant n'est pas proposée par défaut", () => {
    const cat = structuredClone(freshSemis);
    cat.matches[0] = { ...cat.matches[0], done: true, winner: "a1", periods: [entered(0, 1, 0), entered(1, 1, 0)] };
    cat.matches[1] = { ...cat.matches[1], periods: [period(0, { launchedAt: "x" }), period(1)] };
    cat.matches[2] = { ...cat.matches[2], teamA: "a1", teamB: "a2" };
    expect(defaultFinalSeries(finalsOf([cat]))).toEqual([]);
  });

  it("rencontre exemptée d'un tour : prête plus tôt, proposée seulement une fois le tour précédent lancé", () => {
    const cat = structuredClone(freshSemis);
    // La finale est prête (équipes connues) pendant que s2 se joue encore : candidate, pas par défaut.
    cat.matches[0] = { ...cat.matches[0], done: true, winner: "a1", periods: [entered(0, 1, 0), entered(1, 1, 0)] };
    cat.matches[2] = { ...cat.matches[2], teamA: "a1", teamB: "a2" };
    expect(defaultFinalSeries(finalsOf([cat]))).toEqual([{ matchId: "s2", idx: 0 }]);
    expect(finalPeriodCandidates(finalsOf([cat])).map((c) => c.matchId)).toEqual(["s2", "f"]);
  });
});

describe("sharesTeam", () => {
  it("vrai si deux rencontres cochées ont une équipe en commun", () => {
    expect(sharesTeam([{ teamA: "a1", teamB: "a4" }, { teamA: "a2", teamB: "a3" }])).toBe(false);
    expect(sharesTeam([{ teamA: "a1", teamB: "a2" }, { teamA: "a1", teamB: "a3" }])).toBe(true);
    expect(sharesTeam([])).toBe(false);
  });
});

describe("finalLaunchDay", () => {
  const days = [
    { dayIndex: 0, date: "2026-12-23" },
    { dayIndex: 1, date: "2026-12-24" },
  ];
  const now = new Date("2026-12-23T22:30:00Z"); // 23 h 30 à Paris : encore le 23
  it("jour du bloc « Phase finale »", () => {
    expect(finalLaunchDay({ days, breaks: [{ dayIndex: 1, kind: "finals" }] }, now)).toBe(1);
  });
  it("sinon le jour du planning daté d'aujourd'hui (Paris), sinon le dernier", () => {
    expect(finalLaunchDay({ days, breaks: [{ dayIndex: 1, kind: "pause" }] }, now)).toBe(0);
    expect(finalLaunchDay({ days, breaks: [] }, new Date("2026-12-23T23:30:00Z"))).toBe(1);
    expect(finalLaunchDay({ days, breaks: [] }, new Date("2027-01-10T10:00:00Z"))).toBe(1);
  });
});

describe("qualificationOrder", () => {
  const row = (teamId: string, rank: number, forfeit = false) => ({ teamId, rank, forfeit }) as StandingRow;
  const semis: FinalsConfig = { ...DEFAULT_FINALS, format: "semis" };

  it("ordre préliminaire sans les équipes forfait, borné par qualifiersFor", () => {
    const rows = [row("x1", 1), row("x2", 2, true), row("x3", 3), row("x4", 4), row("x5", 5), row("x6", 6)];
    expect(qualificationOrder(rows, semis, [])).toEqual({
      teamCount: 5,
      ranked: ["x1", "x3", "x4", "x5"],
      tie: null,
    });
  });

  it("égalité à la frontière ou entre têtes de série : tirage exigé", () => {
    const rows = [row("x1", 1), row("x2", 2), row("x3", 3), row("x4", 4), row("x5", 4), row("x6", 6)];
    const frontier = [{ groupId: "c", rank: 4, teamIds: ["x4", "x5"] }];
    expect(qualificationOrder(rows, semis, frontier).tie).toEqual(["x4", "x5"]);
    const seeds = [{ groupId: "c", rank: 1, teamIds: ["x1", "x2"] }];
    expect(qualificationOrder(rows, semis, seeds).tie).toEqual(["x1", "x2"]);
  });

  it("égalité hors des qualifiés, ou avec une équipe forfait : sans effet", () => {
    const rows = [row("x1", 1), row("x2", 2), row("x3", 3), row("x4", 4), row("x5", 5), row("x6", 5)];
    expect(qualificationOrder(rows, semis, [{ groupId: "c", rank: 5, teamIds: ["x5", "x6"] }]).tie).toBeNull();
    const withForfeit = [row("x1", 1), row("x2", 1, true), row("x3", 3)];
    expect(qualificationOrder(withForfeit, semis, [{ groupId: "c", rank: 1, teamIds: ["x1", "x2"] }]).tie).toBeNull();
  });

  describe("groupe Mixte + Féminine « première phase seulement » : unité Féminine", () => {
    const group: PlayGroup = { id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: false };
    const r = (teamId: string, rank: number, categoryId: string) => ({ teamId, rank, categoryId, forfeit: false }) as StandingRow;
    // Classement du groupe : égalités au rang 3 (Mixte + Féminine) et au rang 6 (deux Féminine + une Mixte).
    const standings = {
      g: [
        r("m1", 1, "mixte"),
        r("f1", 2, "feminine"),
        r("m2", 3, "mixte"),
        r("f2", 3, "feminine"),
        r("f3", 5, "feminine"),
        r("m3", 6, "mixte"),
        r("f4", 6, "feminine"),
        r("f5", 6, "feminine"),
      ],
    };

    it("égalité du groupe entre deux catégories : seule l'équipe de l'unité compte, ordre du groupe gardé", () => {
      const rows = qualificationRanking(standings, [group], "feminine");
      expect(rows.map((x) => [x.teamId, x.rank])).toEqual([
        ["f1", 1],
        ["f2", 2],
        ["f3", 3],
        ["f4", 4],
        ["f5", 4],
      ]);
      const ties = [{ groupId: "g", rank: 3, teamIds: ["m2", "f2"] }];
      // f2 n'est à égalité qu'avec une équipe Mixte : pas de tirage pour Féminine.
      expect(qualificationOrder(rows.slice(0, 4), semis, ties)).toEqual({
        teamCount: 4,
        ranked: ["f1", "f2", "f3", "f4"],
        tie: null,
      });
    });

    it("égalité à la frontière entre deux Féminine (et une Mixte) : tirage des seules Féminine", () => {
      const rows = qualificationRanking(standings, [group], "feminine");
      const ties = [{ groupId: "g", rank: 6, teamIds: ["m3", "f4", "f5"] }];
      expect(qualificationOrder(rows, semis, ties)).toEqual({
        teamCount: 5,
        ranked: ["f1", "f2", "f3", "f4"],
        tie: ["f4", "f5"],
      });
    });
  });
});

// ---------------------------------------------------------------------------
// Actions serveur
// ---------------------------------------------------------------------------

beforeEach(() => {
  supabase.rpc.mockClear();
  for (const k of Object.keys(handlers)) delete handlers[k];
  for (const k of Object.keys(tables)) delete tables[k];
  handlers.final_qualify = () => ({ data: null, error: null });
});

const withFinals = (finals: Partial<FinalsConfig>) => {
  tables.tournaments = { data: { finals: { ...DEFAULT_FINALS, ...finals } }, error: null };
};
const ranked = (n: number) => Array.from({ length: n }, (_, i) => team(i + 1));

describe("qualifyCategory", () => {
  it("refuse un ordre de longueur différente de qualifiersFor, sans appel RPC", async () => {
    withFinals({ format: "semis" });
    for (const n of [3, 5]) {
      const r = await qualifyCategory(T, CAT, ranked(n), 6);
      expect(r).toMatchObject({ ok: false, code: "FINALS_INVALID_TEAMS" });
    }
    // Moins de 2 équipes : pas de phase finale.
    expect(await qualifyCategory(T, CAT, ranked(1), 1)).toMatchObject({ ok: false, code: "FINALS_INVALID_TEAMS" });
    expect(calls("final_qualify")).toHaveLength(0);
  });

  it("construit le tableau côté serveur depuis la configuration lue en base", async () => {
    withFinals({ format: "semis", thirdPlace: true });
    expect(await qualifyCategory(T, CAT, ranked(3), 3)).toEqual({ ok: true });
    expect(calls("final_qualify")).toEqual([
      {
        p_tournament_id: T,
        p_category_id: CAT,
        p_ranked: ranked(3),
        p_matches: buildBracket("semis", 3, { thirdPlace: true, placementMatches: false }),
      },
    ]);
  });

  it("format sans phase finale ou personnalisé : refusé sans appel", async () => {
    for (const format of ["none", "custom"] as const) {
      withFinals({ format, qualifiers: format === "custom" ? 4 : null });
      expect(await qualifyCategory(T, CAT, ranked(4), 4)).toMatchObject({
        ok: false,
        code: "FINALS_FORMAT_UNSUPPORTED",
      });
    }
    expect(calls("final_qualify")).toHaveLength(0);
  });

  it("doublon ou identifiant invalide : refusé sans appel ; erreur de la base traduite", async () => {
    withFinals({ format: "final" });
    expect(await qualifyCategory(T, CAT, [team(1), team(1)], 2)).toMatchObject({ ok: false });
    expect(await qualifyCategory(T, CAT, ["x", team(2)], 2)).toMatchObject({ ok: false });
    expect(calls("final_qualify")).toHaveLength(0);
    handlers.final_qualify = () => p0001("CATEGORY_QUALIFIED");
    expect(await qualifyCategory(T, CAT, ranked(2), 2)).toMatchObject({
      ok: false,
      code: "CATEGORY_QUALIFIED",
      message: "Annulez d'abord la qualification de la catégorie ou d'une catégorie de son groupe de rencontre.",
    });
  });
});

describe("saisie et pilotage", () => {
  it("période « point au vainqueur » : vainqueur explicite, scores nuls pour « aucun »", async () => {
    handlers.final_save_period = () => ({ data: null, error: null });
    await savePeriod({ matchId: M, idx: 1, scoreA: null, scoreB: null, winnerSide: "b" });
    await savePeriod({ matchId: M, idx: 1, scoreA: 0, scoreB: 0, winnerSide: null });
    expect(calls("final_save_period")).toEqual([
      { p_match_id: M, p_idx: 1, p_score_a: null, p_score_b: null, p_winner_side: "b", p_reason: null },
      { p_match_id: M, p_idx: 1, p_score_a: 0, p_score_b: 0, p_winner_side: null, p_reason: null },
    ]);
    // Scores inégaux sans vainqueur, ou un seul score : refusé sans appel.
    expect(await savePeriod({ matchId: M, idx: 1, scoreA: 1, scoreB: null, winnerSide: null })).toMatchObject({
      ok: false,
    });
  });

  it("motif de correction rogné, 500 caractères au plus", async () => {
    handlers.final_finish = () => ({ data: null, error: null });
    await finishMatch({ matchId: M, winner: team(1), shootoutA: 4, shootoutB: 3, reason: "  erreur  " });
    expect(calls("final_finish")[0]).toEqual({
      p_match_id: M,
      p_winner: team(1),
      p_shootout_a: 4,
      p_shootout_b: 3,
      p_reason: "erreur",
    });
    expect(await finishMatch({ matchId: M, winner: null, reason: "x".repeat(501) })).toMatchObject({
      ok: false,
      code: "INVALID_REASON",
    });
    handlers.final_forfeit = () => p0001("CORRECTION_REASON_REQUIRED");
    expect(await forfeitFinal({ matchId: M, teamId: team(2), reason: " " })).toMatchObject({
      ok: false,
      code: "CORRECTION_REASON_REQUIRED",
    });
    expect(calls("final_forfeit")[0]).toEqual({ p_match_id: M, p_team_id: team(2), p_reason: null });
  });

  it("réouverture : motif rogné et obligatoire (refusé sans appel s'il est vide), erreur de la base traduite", async () => {
    handlers.final_reopen = () => ({ data: null, error: null });
    expect(await reopenFinal({ matchId: M, reason: "  mauvaise équipe  " })).toEqual({ ok: true });
    expect(calls("final_reopen")).toEqual([{ p_match_id: M, p_reason: "mauvaise équipe" }]);
    expect(await reopenFinal({ matchId: M, reason: " " })).toMatchObject({
      ok: false,
      code: "CORRECTION_REASON_REQUIRED",
    });
    expect(await reopenFinal({ matchId: M, reason: "x".repeat(501) })).toMatchObject({ ok: false, code: "INVALID_REASON" });
    expect(await reopenFinal({ matchId: "x", reason: "motif" })).toMatchObject({ ok: false });
    expect(calls("final_reopen")).toHaveLength(1);
    handlers.final_reopen = () => p0001("FINAL_NEXT_STARTED");
    expect(await reopenFinal({ matchId: M, reason: "motif" })).toMatchObject({
      ok: false,
      code: "FINAL_NEXT_STARTED",
    });
  });

  it("composition : 1 à 6 périodes valides", async () => {
    handlers.final_set_periods = () => ({ data: null, error: null });
    const p = { label: "Panna", minutes: 3, mode: "winner_point" as const, workshopId: null };
    expect(await setMatchPeriods({ matchId: M, periods: [p] })).toEqual({ ok: true });
    expect(await setMatchPeriods({ matchId: M, periods: [] })).toMatchObject({ ok: false });
    expect(await setMatchPeriods({ matchId: M, periods: [{ ...p, minutes: 31 }] })).toMatchObject({ ok: false });
    expect(calls("final_set_periods")).toEqual([{ p_match_id: M, p_periods: [p] }]);
  });

  it("lancement des périodes : couples (rencontre, période) transmis tels quels, relance explicite (false par défaut)", async () => {
    handlers.live_launch_final = () => ({ data: null, error: null });
    const slots = [
      { matchId: M, idx: 0 },
      { matchId: id(4), idx: 2, relaunch: true },
    ];
    expect(await launchFinalPeriods(T, 1, slots)).toEqual({ ok: true });
    expect(calls("live_launch_final")).toEqual([
      {
        p_tournament_id: T,
        p_day_index: 1,
        p_slots: [
          { matchId: M, idx: 0, relaunch: false },
          { matchId: id(4), idx: 2, relaunch: true },
        ],
      },
    ]);
    expect(await launchFinalPeriods(T, 1, [])).toMatchObject({ ok: false, code: "LIVE_INVALID_SLOT" });
    expect(await launchFinalPeriods(T, 1, [slots[0], slots[0]])).toMatchObject({ ok: false });
  });
});

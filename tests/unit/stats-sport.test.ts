import { describe, expect, it, vi } from "vitest";
import { computeStandings, REST_POINTS, type TieBreaker } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import type { ScoringRule } from "@/domain/scoring/rules";
import { buildClosure } from "@/lib/closure/results";
import type { PublicFinalMatch, PublicFinals } from "@/lib/finals/schemas";
import { standingsSnapshot } from "@/lib/results/public-standings";
import type { PublicResults } from "@/lib/results/schemas";
import { buildSportStats, maxMatchPoints } from "@/lib/stats/sport";
import type { WorkshopFamily } from "@/lib/stats/schemas";

const NOW = new Date("2026-06-21T00:00:00Z");
const VERSUS: ScoringRule = { type: "versus", win: 3, draw: 1, loss: 0 };

const team = (n: number, categoryId: string, groupId: string): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId,
  status: "confirmed",
});
const workshop = (id: string): WorkshopRef => ({
  id,
  label: `Atelier ${id}`,
  locationLabel: `Terrain ${id}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});
const family = (
  workshopId: string,
  familyId: string,
  familyLabel: string,
  familyOrder: number,
  rule: ScoringRule = VERSUS,
): WorkshopFamily => ({
  workshopId,
  familyId,
  familyLabel,
  familyOrder,
  rule,
});

type Pairing = [round: number, workshop: string, a: number, b: number];

function snapshotOf(opts: {
  categories: { id: string; label: string }[];
  teams: TeamRef[];
  groups: PlayGroup[];
  pairings: Pairing[];
  breaks?: ScheduleDraft["breaks"];
  extraMatches?: ScheduleDraft["matches"];
  workshops: string[];
}) {
  const groupOf = new Map(opts.teams.map((t) => [t.id, t.groupId]));
  const matches: ScheduleDraft["matches"] = opts.pairings.map(([round, w, a, b]) => ({
    phase: "rotation",
    round,
    workshopId: w,
    groupId: groupOf.get(`t${a}`)!,
    teams: [
      { teamId: `t${a}`, position: 1 },
      { teamId: `t${b}`, position: 2 },
    ],
  }));
  matches.push(...(opts.extraMatches ?? []));
  const rounds = Math.max(...opts.pairings.map((p) => p[0]));
  return buildSnapshot(
    {
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
      roundMinutes: 10,
      days: [
        {
          dayIndex: 1,
          date: "2026-06-20",
          startTime: "09:00",
          targetEndTime: null,
          roundCount: rounds,
          categoryIds: null,
        },
      ],
      breaks: opts.breaks ?? [],
      matches,
    },
    {
      tournament: {
        id: "x",
        name: "Tournoi",
        slug: "t",
        startsOn: "2026-06-20",
        endsOn: "2026-06-20",
      },
      teams: opts.teams,
      workshops: opts.workshops.map(workshop),
      categories: opts.categories,
      groups: opts.groups,
      generatedAt: "2026-06-14T07:00:00.000Z",
    },
  );
}

type Result = PublicResults["results"][number];
type Card = Result["teams"][number]["card"];

/** Duel saisi `sa`-`sb` (victoire 3, nul 1, défaite 0) ; `cardA` : carte de l'équipe A (double point compris). */
function duel(groupId: string, [round, w, a, b]: Pairing, sa: number, sb: number, cardA: Card = null): Result {
  const side = (teamId: string, gf: number, ga: number, card: Card) => {
    const outcome = (gf > ga ? "win" : gf === ga ? "draw" : "loss") as "win" | "draw" | "loss";
    const base = gf > ga ? 3 : gf === ga ? 1 : 0;
    return {
      teamId,
      score: gf,
      points: card === "double_point" && outcome === "win" ? base * 2 : base,
      outcome,
      goalsFor: gf,
      goalsAgainst: ga,
      forfeit: false,
      card,
    };
  };
  return {
    matchId: `m-${round}-${w}`,
    phase: "rotation",
    round,
    breakIndex: null,
    workshopId: w,
    groupId,
    updatedAt: "2026-06-20T10:00:00Z",
    teams: [side(`t${a}`, sa, sb, cardA), side(`t${b}`, sb, sa, null)],
  };
}

function publicResults(results: Result[], teams: TeamRef[], tieBreakers: TieBreaker[]): PublicResults {
  return {
    results,
    story: [],
    teamStatus: Object.fromEntries(teams.map((t) => [t.id, "confirmed" as const])),
    forfeitSince: {},
    draws: {},
    forfeits: [],
    classicWorkshopIds: [],
    tieBreakers,
    bonus: {},
  };
}

// ---------------------------------------------------------------------------
// Catégorie seule, 4 équipes. w1 Classique, w2 Cultures urbaines (duels 3/1/0), w3 Sport-Citoyenneté
// (coopération), w4 Freestyle (contrat, jamais joué), wr Rupture (duels, bloc après le tour 3).
// ---------------------------------------------------------------------------

const teams = [1, 2, 3, 4].map((n) => team(n, "A", "A"));
const pairings: Pairing[] = [
  [1, "w1", 1, 2],
  [1, "w2", 3, 4],
  [2, "w1", 1, 3],
  [2, "w2", 2, 4],
  [3, "w2", 1, 4],
  [3, "w1", 2, 3],
  [4, "w3", 3, 4],
  [4, "w4", 1, 2],
  [5, "w1", 1, 3],
];
const snapshot = snapshotOf({
  categories: [{ id: "A", label: "11-14 ans" }],
  teams,
  groups: [],
  pairings,
  workshops: ["w1", "w2", "w3", "w4", "wr", "ws"],
  breaks: [
    {
      dayIndex: 1,
      afterRound: 3,
      kind: "rupture",
      label: "Duels",
      minutes: 20,
      workshopId: "wr",
      ruptureFormat: "duels",
      sortOrder: 0,
    },
    // 11 Story : un atelier au déroulé, aucune rencontre au planning.
    { dayIndex: 1, afterRound: 4, kind: "story", label: "11 Story", minutes: 10, workshopId: "ws", sortOrder: 1 },
  ],
  extraMatches: [
    {
      phase: "rupture",
      breakIndex: 0,
      workshopId: "wr",
      groupId: "A",
      teams: [
        { teamId: "t2", position: 1 },
        { teamId: "t3", position: 2 },
      ],
    },
  ],
});
const coop: Result = {
  matchId: "m-4-w3",
  phase: "rotation",
  round: 4,
  breakIndex: null,
  workshopId: "w3",
  groupId: "A",
  updatedAt: "2026-06-20T10:00:00Z",
  teams: [
    {
      teamId: "t3",
      score: null,
      points: 4,
      outcome: "win",
      goalsFor: null,
      goalsAgainst: null,
      forfeit: false,
      card: null,
    },
    {
      teamId: "t4",
      score: null,
      points: 2,
      outcome: "loss",
      goalsFor: null,
      goalsAgainst: null,
      forfeit: false,
      card: null,
    },
  ],
};
const rupture: Result = {
  ...duel("A", [0, "wr", 2, 3], 2, 0),
  matchId: "r-2-3",
  phase: "rupture",
  round: null,
  breakIndex: 0,
};
/**
 * t1 : bat t2 3-1 (w1), perd 0-2 contre t3 (w1), bat t4 4-1 en double point (w2). t2 : bat t4 5-0
 * (w2), bat t3 2-1 (w1), bat t3 2-0 en rupture. t3-t4 2-2 (w2). Tours 4 (w4) et 5 non saisis, sauf w3.
 * Points : t2 13 (dont repos du tour 5), t1 9, t3 8 (dont repos), t4 7 (dont repos).
 */
const results = [
  duel("A", pairings[0], 3, 1),
  duel("A", pairings[1], 2, 2),
  duel("A", pairings[2], 0, 2),
  duel("A", pairings[3], 5, 0),
  duel("A", pairings[4], 4, 1, "double_point"),
  duel("A", pairings[5], 2, 1),
  rupture,
  coop,
];
const families: WorkshopFamily[] = [
  family("w1", "classic", "Classique", 1),
  family("w2", "urban", "Cultures urbaines", 3),
  family("w3", "citizenship", "Sport-Citoyenneté", 2, {
    type: "cooperation",
    success: 4,
    failure: 2,
  }),
  family("w4", "freestyle", "Freestyle imposé", 4, {
    type: "contract",
    fulfilled: 6,
    failed: 0,
  }),
  family("wr", "rupture", "Rupture", 5),
  family("ws", "social", "11 Story Insta", 6, { type: "contract", fulfilled: 6, failed: 0 }),
];
const tieBreakers: TieBreaker[] = ["points", "goal_difference"];
const pub = publicResults(results, teams, tieBreakers);

function stats(over: { results?: PublicResults; finals?: PublicFinals | null; families?: WorkshopFamily[] } = {}) {
  const res = over.results ?? pub;
  const finals = over.finals ?? null;
  const closure = buildClosure({
    snapshot,
    results: res,
    finals,
    tieBreakers,
    finalsFormat: "none",
    now: NOW,
  });
  return buildSportStats({
    closure,
    snapshot,
    results: res,
    finals,
    families: over.families ?? families,
    now: NOW,
  });
}

describe("maxMatchPoints", () => {
  it("meilleur résultat possible selon la règle", () => {
    expect(maxMatchPoints({ type: "versus", win: 4, draw: 2, loss: 2 })).toBe(4);
    expect(maxMatchPoints({ type: "cooperation", success: 4, failure: 2 })).toBe(4);
    expect(maxMatchPoints({ type: "winners", winner: 3, other: 0 })).toBe(3);
    expect(maxMatchPoints({ type: "ranking", places: [6, 4, 3], others: 2 })).toBe(6);
    expect(maxMatchPoints({ type: "contract", fulfilled: 6, failed: 0 })).toBe(6);
  });
});

describe("buildSportStats — équipes et radar", () => {
  const s = stats();
  const byId = (id: string) => s.teams.find((t) => t.teamId === id)!;

  it("radar : un axe par famille (ordre des familles), part des points sur le maximum possible", () => {
    const t1 = byId("t1");
    expect(t1.radar.map((a) => a.familyId)).toEqual(["classic", "citizenship", "urban", "freestyle", "rupture"]);
    const axis = (id: string) => t1.radar.find((a) => a.familyId === id)!.value;
    // 1 duel gagné sur 2 en Classique.
    expect(axis("classic")).toBe(0.5);
    // Double point compté sans doublement : jamais au-delà de 1.
    expect(axis("urban")).toBe(1);
    // Aucune rencontre jouée en Rupture, en Sport-Citoyenneté ni en Freestyle : null, jamais 0.
    expect(axis("rupture")).toBeNull();
    expect(axis("citizenship")).toBeNull();
    expect(axis("freestyle")).toBeNull();
    expect(byId("t2").radar.find((a) => a.familyId === "rupture")!.value).toBe(1);
    expect(byId("t3").radar.find((a) => a.familyId === "citizenship")!.value).toBe(1);
    for (const t of s.teams) for (const a of t.radar) if (a.value !== null) expect(a.value).toBeLessThanOrEqual(1);
  });

  it("classement, V/N/D, buts, plus large victoire, série, rupture", () => {
    expect(s.teams.map((t) => [t.teamId, t.rank, t.points])).toEqual([
      ["t2", 1, 13],
      ["t1", 2, 9],
      ["t3", 3, 8],
      ["t4", 4, 7],
    ]);
    expect(byId("t2")).toMatchObject({
      categoryId: "A",
      groupId: "A",
      wins: 3,
      draws: 0,
      losses: 1,
      goalsFor: 10,
      goalsAgainst: 4,
      biggestWin: 5,
      longestWinStreak: 3,
      ruptures: 3,
      story: 0,
      finalsPath: null,
    });
    expect(byId("t1")).toMatchObject({
      biggestWin: 3,
      longestWinStreak: 1,
      ruptures: 0,
    });
    expect(byId("t4")).toMatchObject({ biggestWin: null, longestWinStreak: 0 });
    expect(byId("t2").points).toBe(3 + 3 + 3 + REST_POINTS);
  });

  it("famille sans rencontre au planning (11 Story) : aucun axe", () => {
    for (const t of s.teams) expect(t.radar.some((a) => a.familyId === "social")).toBe(false);
  });

  it("points par famille : points bruts (double point compris), mêmes familles que le radar", () => {
    expect(byId("t1").familyPoints).toEqual([
      { familyId: "classic", label: "Classique", points: 3 },
      { familyId: "citizenship", label: "Sport-Citoyenneté", points: 0 },
      { familyId: "urban", label: "Cultures urbaines", points: 6 },
      { familyId: "freestyle", label: "Freestyle imposé", points: 0 },
      { familyId: "rupture", label: "Rupture", points: 0 },
    ]);
    for (const t of s.teams) expect(t.familyPoints.map((f) => f.familyId)).toEqual(t.radar.map((a) => a.familyId));
  });

  it("forfait : rencontre non jouée (ni radar, ni points par famille, ni atelier)", () => {
    const forfeit: Result = {
      matchId: "m-4-w4",
      phase: "rotation",
      round: 4,
      breakIndex: null,
      workshopId: "w4",
      groupId: "A",
      updatedAt: "2026-06-20T10:00:00Z",
      teams: [
        {
          teamId: "t1",
          score: null,
          points: 6,
          outcome: "win",
          goalsFor: null,
          goalsAgainst: null,
          forfeit: false,
          card: null,
        },
        {
          teamId: "t2",
          score: null,
          points: 0,
          outcome: "loss",
          goalsFor: null,
          goalsAgainst: null,
          forfeit: true,
          card: null,
        },
      ],
    };
    const f = stats({ results: { ...pub, results: [...results, forfeit] } });
    const team = (id: string) => f.teams.find((t) => t.teamId === id)!;
    for (const id of ["t1", "t2"]) {
      expect(team(id).radar.find((a) => a.familyId === "freestyle")!.value).toBeNull();
      expect(team(id).familyPoints.find((x) => x.familyId === "freestyle")!.points).toBe(0);
    }
    expect(f.workshops.find((x) => x.workshopId === "w4")).toMatchObject({ played: 0, successRate: null });
  });

  it("règle d'atelier illisible : aucune contribution au radar, signalée une fois", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = families.map((f) => (f.workshopId === "w2" ? { ...f, rule: { type: "versus", win: -1 } } : f));
    const b = stats({ families: broken });
    const t1 = b.teams.find((t) => t.teamId === "t1")!;
    expect(t1.radar.find((a) => a.familyId === "urban")!.value).toBeNull();
    expect(t1.radar.find((a) => a.familyId === "classic")!.value).toBe(0.5);
    expect(b.workshops.find((x) => x.workshopId === "w2")!.drawShare).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("11 Story : points de l'équipe", () => {
    const withStory = stats({
      results: { ...pub, story: [{ teamId: "t4", points: 5 }] },
    });
    expect(withStory.teams.find((t) => t.teamId === "t4")!.story).toBe(5);
  });
});

describe("buildSportStats — rang tour après tour", () => {
  const s = stats();

  it("une étape par tour joué du groupe", () => {
    expect(s.rankEvolution).toHaveLength(1);
    expect(s.rankEvolution[0]).toMatchObject({
      groupId: "A",
      label: "11-14 ans",
    });
    // Tours 1 à 4 joués ; tour 5 au planning, sans résultat.
    expect(s.rankEvolution[0].steps.map((st) => st.round)).toEqual([1, 2, 3, 4]);
  });

  it("rang au tour 1 = classement des seuls résultats du tour 1", () => {
    const base = standingsSnapshot(snapshot);
    const end1 = base.rounds.find((r) => r.round === 1)!.end;
    const expected = computeStandings({
      snapshot: base,
      results: results.filter((r) => r.phase === "rotation" && r.round === 1),
      story: [],
      teamStatus: pub.teamStatus,
      forfeitSince: {},
      draws: {},
      classicWorkshopIds: [],
      tieBreakers,
      restPoints: REST_POINTS,
      now: new Date(end1),
    }).A.map((r) => ({ teamId: r.teamId, rank: r.rank }));
    expect(s.rankEvolution[0].steps[0].ranks).toEqual(expected);
    expect(expected.map((r) => r.teamId)).toEqual(["t1", "t3", "t4", "t2"]);
  });

  it("la rupture compte à partir du tour qui la suit", () => {
    const [, , step3, step4] = s.rankEvolution[0].steps;
    // Après le tour 3 : t1 9, t2 6 ; avec la rupture (t2 +3, différence +6) t2 passe devant au tour 4.
    expect(step3.ranks.slice(0, 2)).toEqual([
      { teamId: "t1", rank: 1 },
      { teamId: "t2", rank: 2 },
    ]);
    expect(step4.ranks[0]).toEqual({ teamId: "t2", rank: 1 });
  });
});

describe("buildSportStats — ateliers", () => {
  const s = stats();
  const w = (id: string) => s.workshops.find((x) => x.workshopId === id)!;

  it("rencontres, score moyen, part de nuls, écart moyen, réussite", () => {
    expect(s.workshops.map((x) => x.workshopId)).toEqual(["w1", "w2", "w3", "w4", "wr", "ws"]);
    expect(w("w1")).toMatchObject({
      label: "Atelier w1",
      familyLabel: "Classique",
      played: 3,
      drawShare: 0,
      successRate: null,
    });
    expect(w("w1").averageScore).toBeCloseTo(9 / 6);
    expect(w("w1").averageGap).toBeCloseTo(5 / 3);
    expect(w("w2").drawShare).toBeCloseTo(1 / 3);
    expect(w("w2").averageGap).toBeCloseTo(8 / 3);
    expect(w("w3")).toMatchObject({
      played: 1,
      successRate: 0.5,
      averageScore: null,
      averageGap: null,
      drawShare: null,
    });
  });

  it("atelier sans rencontre jouée : champs null, exclu du plus disputé", () => {
    expect(w("w4")).toEqual({
      workshopId: "w4",
      label: "Atelier w4",
      familyLabel: "Freestyle imposé",
      played: 0,
      averageScore: null,
      drawShare: null,
      successRate: null,
      averageGap: null,
    });
    expect(s.closestWorkshopId).toBe("w1");
  });

  it("aucune rencontre jouée : aucun atelier le plus disputé", () => {
    const empty = stats({ results: publicResults([], teams, tieBreakers) });
    expect(empty.closestWorkshopId).toBeNull();
    expect(empty.highlights[0]).toMatchObject({
      bestAttack: null,
      bestDefense: null,
      biggestWin: null,
    });
    for (const t of empty.teams) expect(t.radar.every((a) => a.value === null)).toBe(true);
  });
});

describe("buildSportStats — faits marquants par groupe", () => {
  it("meilleure attaque, meilleure défense (égalité : première du classement), plus large victoire", () => {
    const [h] = stats().highlights;
    expect(h).toEqual({
      groupId: "A",
      label: "11-14 ans",
      bestAttack: { teamId: "t2", goalsFor: 10 },
      // t1 et t2 encaissent 4 : t2 est devant au classement.
      bestDefense: { teamId: "t2", goalsAgainst: 4 },
      biggestWin: { teamIds: ["t2", "t4"], gap: 5, workshop: "Atelier w2" },
    });
  });
});

describe("buildSportStats — phase finale", () => {
  it("parcours de chaque équipe qualifiée", () => {
    const match = (p: Partial<PublicFinalMatch>): PublicFinalMatch => ({
      id: "f0",
      idx: 0,
      round: 1,
      stage: "main",
      label: "Finale",
      teamA: "t2",
      teamB: "t1",
      sourceA: { kind: "seed", seed: 1 },
      sourceB: { kind: "seed", seed: 2 },
      places: [1, 2],
      winner: "t1",
      decidedBy: "score",
      forfeitTeam: null,
      shootoutA: null,
      shootoutB: null,
      done: true,
      periods: [],
      ...p,
    });
    const finals: PublicFinals = {
      seeding: "ranking",
      versus: { win: 3, draw: 1, loss: 0, tieCountsAsWin: false },
      groups: [],
      categories: [
        {
          categoryId: "A",
          unitId: "A",
          label: "11-14 ans",
          seeds: [
            { seed: 1, teamId: "t2", prelimRank: 1, categoryId: "A" },
            { seed: 2, teamId: "t1", prelimRank: 2, categoryId: "A" },
            { seed: 3, teamId: "t3", prelimRank: 3, categoryId: "A" },
            { seed: 4, teamId: "t4", prelimRank: 4, categoryId: "A" },
          ],
          matches: [
            match({
              id: "f1",
              idx: 0,
              label: "Match pour la 3e place",
              stage: "third",
              teamA: "t3",
              teamB: "t4",
              winner: null,
              done: false,
              decidedBy: null,
              places: [3, 4],
            }),
            match({ id: "f2", idx: 1 }),
          ],
        },
      ],
    };
    const s = stats({ finals });
    const path = (id: string) => s.teams.find((t) => t.teamId === id)!.finalsPath;
    expect(path("t1")).toBe("Finale : victoire");
    expect(path("t2")).toBe("Finale : défaite");
    expect(path("t3")).toBe("Match pour la 3e place");
  });
});

describe("buildSportStats — groupe fusionné", () => {
  const G = "g-mixte-feminine";
  const mergedTeams = [...[1, 2, 3].map((n) => team(n, "mixte", G)), ...[5, 6].map((n) => team(n, "feminine", G))];
  const mergedPairings: Pairing[] = [
    [1, "w1", 1, 5],
    [1, "w2", 2, 6],
    [2, "w1", 3, 6],
    [2, "w2", 1, 2],
  ];
  const groups: PlayGroup[] = [{ id: G, categoryIds: ["mixte", "feminine"], finalsMerged: false }];
  const merged = snapshotOf({
    categories: [
      { id: "mixte", label: "Mixte" },
      { id: "feminine", label: "Féminine" },
    ],
    teams: mergedTeams,
    groups,
    pairings: mergedPairings,
    workshops: ["w1", "w2"],
  });
  const mergedPub = publicResults(
    mergedPairings.map((p) => duel(G, p, 1, 3)),
    mergedTeams,
    tieBreakers,
  );

  it("un seul groupe, ses équipes des deux catégories", () => {
    const closure = buildClosure({
      snapshot: merged,
      results: mergedPub,
      finals: null,
      tieBreakers,
      finalsFormat: "none",
      now: NOW,
    });
    const s = buildSportStats({
      closure,
      snapshot: merged,
      results: mergedPub,
      finals: null,
      families,
      now: NOW,
    });
    expect(s.rankEvolution.map((g) => [g.groupId, g.label])).toEqual([[G, "Mixte + Féminine"]]);
    expect(s.rankEvolution[0].steps.map((st) => st.ranks.map((r) => r.teamId).sort())).toEqual([
      ["t1", "t2", "t3", "t5", "t6"],
      ["t1", "t2", "t3", "t5", "t6"],
    ]);
    expect(s.highlights.map((h) => h.groupId)).toEqual([G]);
    expect(new Set(s.teams.map((t) => t.groupId))).toEqual(new Set([G]));
    expect(new Set(s.teams.map((t) => t.categoryId))).toEqual(new Set(["mixte", "feminine"]));
    // t5 bat t1 3-1 (rencontre entre catégories) : plus large victoire du groupe.
    expect(s.highlights[0].biggestWin).toEqual({
      teamIds: ["t5", "t1"],
      gap: 2,
      workshop: "Atelier w1",
    });
  });
});

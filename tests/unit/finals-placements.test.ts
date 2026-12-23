import { describe, expect, it } from "vitest";
import { buildBracket, type PlannedFinal } from "@/domain/finals/bracket";
import { finalPlacements, finalStandings, type FinalMatchView } from "@/domain/finals/placements";
import type { StandingRow } from "@/domain/ranking/standings";

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

/** Simule un tableau : le mieux classé gagne chaque rencontre ; retourne les vues. */
function play(plan: PlannedFinal[], seeds: string[], upTo = plan.length): FinalMatchView[] {
  const seedNo = (id: string) => seeds.indexOf(id);
  const winner = new Map<number, string>();
  const loser = new Map<number, string>();
  const views: FinalMatchView[] = [];
  const team = (s: PlannedFinal["a"]) =>
    s.kind === "seed" ? seeds[s.seed - 1] : ((s.kind === "winner" ? winner : loser).get(s.match) ?? null);
  for (const m of plan) {
    const [a, b] = [team(m.a), team(m.b)];
    const done = m.index < upTo && a !== null && b !== null;
    let w: string | null = null;
    if (done) {
      w = seedNo(a!) < seedNo(b!) ? a! : b!;
      winner.set(m.index, w);
      loser.set(m.index, w === a ? b! : a!);
    }
    views.push({
      index: m.index,
      round: m.round,
      stage: m.stage,
      places: m.places,
      teamA: a,
      teamB: b,
      winner: w,
      done,
    });
  }
  return views;
}

const result = (r: ReturnType<typeof finalPlacements>) => r?.map((p) => `${p.teamId}:${p.place}${p.tied ? "=" : ""}`);

describe("finalPlacements", () => {
  it("null tant qu'une rencontre n'est pas terminée", () => {
    const s = teams(4);
    const { matches } = buildBracket("semis", 4, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(finalPlacements(play(matches, s, 3), s)).toBeNull();
  });

  it("demi-finales avec petite finale : 1 à 4", () => {
    const s = teams(4);
    const { matches } = buildBracket("semis", 4, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(["t1:1", "t2:2", "t3:3", "t4:4"]);
  });

  it("demi-finales sans petite finale : deux 3e ex æquo, ordre = tête de série", () => {
    const s = teams(4);
    const { matches } = buildBracket("semis", 4, noThird);
    expect(result(finalPlacements(play(matches, s), s))).toEqual(["t1:1", "t2:2", "t3:3=", "t4:3="]);
  });

  it("demi-finales à 3 : le perdant de la demi-finale est 3e, sans ex æquo", () => {
    const s = teams(3);
    const { matches } = buildBracket("semis", 3, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(["t1:1", "t2:2", "t3:3"]);
  });

  it("quarts sans classement : quatre 5e ex æquo", () => {
    const s = teams(8);
    const { matches } = buildBracket("quarters", 8, noThird);
    expect(result(finalPlacements(play(matches, s), s))).toEqual([
      "t1:1",
      "t2:2",
      "t3:3=",
      "t4:3=",
      "t5:5=",
      "t6:5=",
      "t7:5=",
      "t8:5=",
    ]);
  });

  it("quarts avec petite finale et classement 5–8 : 1 à 8", () => {
    const s = teams(8);
    const { matches } = buildBracket("quarters", 8, {
      thirdPlace: true,
      placementMatches: true,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(s.map((t, i) => `${t}:${i + 1}`));
  });

  it("quarts à 6 sans classement : perdants des quarts 5e ex æquo", () => {
    const s = teams(6);
    const { matches } = buildBracket("quarters", 6, noThird);
    expect(result(finalPlacements(play(matches, s), s))).toEqual(["t1:1", "t2:2", "t3:3=", "t4:3=", "t5:5=", "t6:5="]);
  });

  it("quarts à 6 avec classement : 5e entre les deux perdants", () => {
    const s = teams(6);
    const { matches } = buildBracket("quarters", 6, {
      thirdPlace: true,
      placementMatches: true,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(s.map((t, i) => `${t}:${i + 1}`));
  });

  it("quarts à 7 avec classement : la 7e équipe garde la 7e place", () => {
    const s = teams(7);
    const { matches } = buildBracket("quarters", 7, {
      thirdPlace: true,
      placementMatches: true,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(s.map((t, i) => `${t}:${i + 1}`));
  });

  it("quarts à 5 avec classement : le perdant du seul quart est 5e", () => {
    const s = teams(5);
    const { matches } = buildBracket("quarters", 5, {
      thirdPlace: true,
      placementMatches: true,
    });
    expect(result(finalPlacements(play(matches, s), s))).toEqual(s.map((t, i) => `${t}:${i + 1}`));
  });

  it("tableau complet à 12 sans petite finale : 3e, 5e, 9e ex æquo", () => {
    const s = teams(12);
    const { matches } = buildBracket("full_bracket", 12, noThird);
    const r = finalPlacements(play(matches, s), s)!;
    expect(r.map((p) => p.place)).toEqual([1, 2, 3, 3, 5, 5, 5, 5, 9, 9, 9, 9]);
    expect(r.map((p) => p.tied)).toEqual([false, false, true, true, true, true, true, true, true, true, true, true]);
    expect(r.slice(8).map((p) => p.teamId)).toEqual(["t9", "t10", "t11", "t12"]);
  });

  it("tableau complet à 5 : 4 et 5 perdent leurs tours, 5e seule", () => {
    const s = teams(5);
    const { matches } = buildBracket("full_bracket", 5, noThird);
    expect(result(finalPlacements(play(matches, s), s))).toEqual(["t1:1", "t2:2", "t3:3=", "t4:3=", "t5:5"]);
  });

  it("classement pour tous à 5 : la dernière garde sa place", () => {
    const s = teams(5);
    const { matches } = buildBracket("placement_all", 5, noThird);
    expect(result(finalPlacements(play(matches, s), s))).toEqual(s.map((t, i) => `${t}:${i + 1}`));
  });

  it("poule : points puis tête de série", () => {
    const s = teams(3);
    const mk = (
      index: number,
      a: string,
      b: string,
      pa: number,
      pb: number,
      winner: string | null,
    ): FinalMatchView => ({
      index,
      round: 1,
      stage: "pool",
      places: null,
      teamA: a,
      teamB: b,
      winner,
      done: true,
      poolPoints: { a: pa, b: pb },
    });
    const views = [mk(0, "t1", "t2", 1, 1, null), mk(1, "t1", "t3", 0, 3, "t3"), mk(2, "t2", "t3", 1, 1, null)];
    // t1 : 1, t2 : 2, t3 : 4
    expect(result(finalPlacements(views, s))).toEqual(["t3:1", "t2:2", "t1:3"]);
    // Égalité de points : tête de série.
    const tie = [mk(0, "t1", "t2", 1, 1, null), mk(1, "t1", "t3", 1, 1, null), mk(2, "t2", "t3", 1, 1, null)];
    expect(result(finalPlacements(tie, s))).toEqual(["t1:1", "t2:2", "t3:3"]);
  });

  describe("départage de la poule", () => {
    const s = ["t1", "t2", "t3", "t4"];
    const pm = (index: number, a: string, b: string, sa: number, sb: number): FinalMatchView => ({
      index,
      round: 1,
      stage: "pool",
      places: null,
      teamA: a,
      teamB: b,
      winner: sa === sb ? null : sa > sb ? a : b,
      done: true,
      poolPoints: sa === sb ? { a: 1, b: 1 } : sa > sb ? { a: 3, b: 0 } : { a: 0, b: 3 },
      score: { a: sa, b: sb },
    });
    // t3 et t4 à 6 points chacun : t3 bat t4 mais t4 a la meilleure différence ; t1 et t2 derniers.
    const matches = [
      pm(0, "t3", "t4", 1, 0),
      pm(1, "t3", "t1", 0, 1),
      pm(2, "t3", "t2", 1, 0),
      pm(3, "t4", "t1", 5, 0),
      pm(4, "t4", "t2", 5, 0),
      pm(5, "t1", "t2", 0, 0),
    ];
    // Points : t3 6, t4 6, t1 4, t2 1.
    it("égalité de points séparée par la différence de buts", () => {
      expect(result(finalPlacements(matches, s, ["points", "goal_difference"]))).toEqual([
        "t4:1",
        "t3:2",
        "t1:3",
        "t2:4",
      ]);
    });
    it("confrontation directe avant la différence", () => {
      expect(result(finalPlacements(matches, s, ["points", "head_to_head", "goal_difference"]))).toEqual([
        "t3:1",
        "t4:2",
        "t1:3",
        "t2:4",
      ]);
    });
    it("sans critère : tête de série", () => {
      expect(result(finalPlacements(matches, s, []))).toEqual(["t3:1", "t4:2", "t1:3", "t2:4"]);
      expect(result(finalPlacements(matches, s, ["classic_points", "draw"]))).toEqual(["t3:1", "t4:2", "t1:3", "t2:4"]);
    });
  });

  it("poule inachevée : null", () => {
    const v: FinalMatchView = {
      index: 0,
      round: 1,
      stage: "pool",
      places: null,
      teamA: "t1",
      teamB: "t2",
      winner: null,
      done: false,
    };
    expect(finalPlacements([v], ["t1", "t2"])).toBeNull();
  });
});

const noThird = { thirdPlace: false, placementMatches: false };

const prow = (rank: number, i: number, bonus = 0): StandingRow => ({
  rank,
  teamId: `t${i}`,
  number: i,
  name: `Équipe ${i}`,
  categoryId: "c",
  points: 10 - i,
  bonus,
  played: 3,
  wins: 0,
  draws: 0,
  losses: 0,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
});

describe("finalStandings", () => {
  const prelim = [prow(1, 1), prow(2, 2), prow(3, 3), prow(4, 4), prow(5, 5), prow(5, 6), prow(7, 7)];

  it("placements null : préliminaire, ex æquo conservés", () => {
    const r = finalStandings(prelim, null);
    expect(r.map((x) => x.finalPlace)).toEqual([1, 2, 3, 4, 5, 5, 7]);
    expect(r.map((x) => x.tied)).toEqual([false, false, false, false, true, true, false]);
  });

  it("qualifiés placés d'abord, puis non qualifiés dans l'ordre préliminaire", () => {
    const placements = [
      { teamId: "t2", place: 1, tied: false },
      { teamId: "t1", place: 2, tied: false },
      { teamId: "t4", place: 3, tied: true },
      { teamId: "t3", place: 3, tied: true },
    ];
    const r = finalStandings(prelim, placements);
    expect(r.map((x) => [x.teamId, x.finalPlace, x.tied])).toEqual([
      ["t2", 1, false],
      ["t1", 2, false],
      ["t3", 3, true],
      ["t4", 3, true],
      ["t5", 5, true],
      ["t6", 5, true],
      ["t7", 7, false],
    ]);
    // Le rang préliminaire reste lisible.
    expect(r[0].rank).toBe(2);
  });

  it("de bout en bout avec un tableau", () => {
    const s = ["t1", "t2", "t3", "t4"];
    const { matches } = buildBracket("semis", 4, noThird);
    const r = finalStandings(prelim, finalPlacements(play(matches, s), s));
    expect(r.map((x) => `${x.teamId}:${x.finalPlace}`)).toEqual([
      "t1:1",
      "t2:2",
      "t3:3",
      "t4:3",
      "t5:5",
      "t6:5",
      "t7:7",
    ]);
  });
});

describe("finalPlacements : rang préliminaire (tirage au sort)", () => {
  it("poule : égalité parfaite départagée par le rang préliminaire, pas par la tête de série", () => {
    const s = ["t1", "t2", "t3"];
    const mk = (index: number, a: string, b: string): FinalMatchView => ({
      index,
      round: 1,
      stage: "pool",
      places: null,
      teamA: a,
      teamB: b,
      winner: null,
      done: true,
      poolPoints: { a: 1, b: 1 },
      score: { a: 0, b: 0 },
    });
    const views = [mk(0, "t1", "t2"), mk(1, "t1", "t3"), mk(2, "t2", "t3")];
    const rank = { t1: 3, t2: 1, t3: 2 };
    const r = finalPlacements(views, s, [], rank)!;
    expect(r.map((p) => p.teamId)).toEqual(["t2", "t3", "t1"]);
    // Sans rang : ordre des têtes de série.
    expect(finalPlacements(views, s)!.map((p) => p.teamId)).toEqual(["t1", "t2", "t3"]);
  });

  it("éliminés d'un même tour : ordre d'affichage par rang préliminaire", () => {
    const s = teams(4);
    const { matches } = buildBracket("semis", 4, { thirdPlace: false, placementMatches: false });
    const r = finalPlacements(play(matches, s), s, [], { t1: 4, t2: 3, t3: 2, t4: 1 })!;
    // t3 et t4 perdent les demi-finales (3e ex æquo) : t4 (rang 1) avant t3 (rang 2).
    expect(r.filter((p) => p.place === 3).map((p) => p.teamId)).toEqual(["t4", "t3"]);
  });
});

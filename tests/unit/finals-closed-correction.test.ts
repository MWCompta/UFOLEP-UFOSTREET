import { describe, expect, it } from "vitest";
import { closedPeriodsEditable, leavesUndecided } from "@/lib/finals/closed-correction";
import type { PublicFinalMatch, PublicFinalPeriod } from "@/lib/finals/schemas";

const period = (idx: number, a: number | null, b: number | null, p: Partial<PublicFinalPeriod> = {}): PublicFinalPeriod => ({
  idx,
  label: `Période ${idx + 1}`,
  workshopId: null,
  minutes: 6,
  mode: "score",
  extra: false,
  scoreA: a,
  scoreB: b,
  winnerSide: null,
  launchedAt: null,
  entered: a !== null,
  ...p,
});

/** Demi-finale terminée : A gagne 3–1 (période 0), période 1 nulle 0–0. */
const match = (p: Partial<PublicFinalMatch> = {}): PublicFinalMatch => ({
  id: "f0",
  idx: 0,
  round: 1,
  stage: "main",
  label: "Demi-finale 1",
  teamA: "A",
  teamB: "B",
  sourceA: { kind: "seed", seed: 1 },
  sourceB: { kind: "seed", seed: 4 },
  places: null,
  winner: "A",
  decidedBy: "score",
  forfeitTeam: null,
  shootoutA: null,
  shootoutB: null,
  done: true,
  periods: [period(0, 3, 1), period(1, 0, 0)],
  ...p,
});

const ranks = new Map([
  ["A", 1],
  ["B", 4],
]);
const change = (scoreA: number, scoreB: number) => ({ idx: 0, scoreA, scoreB, winnerSide: null });

describe("closedPeriodsEditable", () => {
  it("rencontre terminée au score : périodes corrigeables", () => {
    expect(closedPeriodsEditable(match())).toBe(true);
  });
  it("décidée par forfait ou non terminée : non", () => {
    expect(closedPeriodsEditable(match({ decidedBy: "forfeit", forfeitTeam: "B" }))).toBe(false);
    expect(closedPeriodsEditable(match({ done: false, winner: null, decidedBy: null }))).toBe(false);
  });
});

describe("leavesUndecided", () => {
  it("un vainqueur reste (même ou autre équipe) : accepté", () => {
    expect(leavesUndecided(match(), change(4, 1), "sudden_death", ranks)).toBe(false);
    expect(leavesUndecided(match(), change(0, 2), "sudden_death", ranks)).toBe(false);
  });

  it("égalité en mort subite sans vainqueur désigné : refusé", () => {
    expect(leavesUndecided(match(), change(1, 1), "sudden_death", ranks)).toBe(true);
  });

  it("égalité, vainqueur désigné par la table conservé : accepté", () => {
    expect(leavesUndecided(match({ decidedBy: "table" }), change(1, 1), "sudden_death", ranks)).toBe(false);
  });

  it("égalité, meilleur classement préliminaire : accepté ; prolongation à jouer : refusé", () => {
    expect(leavesUndecided(match(), change(1, 1), "preliminary_rank", ranks)).toBe(false);
    expect(leavesUndecided(match(), change(1, 1), "extra_time", ranks)).toBe(true);
  });

  it("poule finale (le nul compte) et rencontre décidée par forfait : jamais", () => {
    expect(leavesUndecided(match({ stage: "pool" }), change(1, 1), "sudden_death", ranks)).toBe(false);
    expect(leavesUndecided(match({ decidedBy: "forfeit" }), change(1, 1), "sudden_death", ranks)).toBe(false);
  });
});

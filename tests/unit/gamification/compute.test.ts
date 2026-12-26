import { describe, expect, it } from "vitest";
import { computeGamification } from "@/domain/gamification/compute";
import type { ChallengeState, GamificationInput, TeamChallengeCode } from "@/domain/gamification/types";
import type { PublicResults } from "@/lib/results/schemas";
import { buildInput, type FixtureSpec, type SlotKey } from "./fixture";

// Garde-fou de compilation : les résultats publics servent tels quels d'entrée.
const _resultsAssignable: GamificationInput["results"] = {} as PublicResults;
void _resultsAssignable;

type Outcome = "W" | "D" | "L";
const match = (slot: SlotKey, workshop: string, a: string, b: string, goalsA: number, goalsB: number) => {
  const outcome = (x: number, y: number): Outcome => (x > y ? "W" : x < y ? "L" : "D");
  return {
    slot,
    workshop,
    outcomes: { [a]: outcome(goalsA, goalsB), [b]: outcome(goalsB, goalsA) },
    goals: { [a]: goalsA, [b]: goalsB },
  };
};

const RESULTS = [
  match("r1", "w1", "A", "B", 2, 0),
  match("r1", "w2", "C", "D", 1, 1),
  match("r1", "w3", "E", "F", 3, 0),
  match("r2", "w1", "A", "C", 1, 0),
  match("r2", "w2", "B", "E", 2, 2),
  match("r2", "w3", "D", "F", 2, 0),
  match("r3", "w1", "A", "D", 3, 0),
  match("r3", "w2", "B", "F", 1, 0),
  match("r3", "w3", "C", "E", 0, 0),
  match("r4", "w1", "A", "E", 2, 0),
  match("r4", "w2", "B", "D", 1, 1),
  match("r4", "w3", "C", "F", 0, 1),
];

const IDS = ["A", "B", "C", "D", "E", "F"];
const tournament = (over: Partial<FixtureSpec> = {}): FixtureSpec => ({
  teams: IDS.map((id) => ({ id })),
  slots: ["r1", "r2", "r3", "r4"],
  matches: RESULTS.map((r) => ({ slot: r.slot, workshop: r.workshop, teams: Object.keys(r.outcomes) })),
  results: RESULTS,
  ...over,
});

/** Seul w1 est un atelier à score : F n'y passe jamais. */
const input = (over: Partial<FixtureSpec> = {}) => ({ ...buildInput(tournament(over)), scoredWorkshopIds: ["w1"] });

const CODES: TeamChallengeCode[] = [
  "serie",
  "invaincus",
  "equilibristes",
  "meilleure_attaque",
  "remontada",
  "muraille",
  "rebond",
  "finisseurs",
  "briseurs",
  "tir_groupe",
  "demarrage",
];

/** Les défis acquis de chaque équipe ; tous les autres sont ratés. */
const WON: Record<string, TeamChallengeCode[]> = {
  A: ["serie", "invaincus", "meilleure_attaque", "muraille", "finisseurs", "tir_groupe", "demarrage"],
  B: [],
  C: [],
  D: [],
  E: [],
  F: ["remontada"],
};

const expected = (teamId: string) =>
  CODES.filter((code) => !(teamId === "F" && code === "meilleure_attaque")).map((code) => {
    const state: ChallengeState = WON[teamId].includes(code) ? "won" : "failed";
    return code === "meilleure_attaque" ? { code, workshopId: "w1", state } : { code, state };
  });

describe("computeGamification", () => {
  it("6 équipes sur 4 tours : états de chaque équipe, dans l'ordre du catalogue", () => {
    const { teams } = computeGamification(input());
    expect(Object.keys(teams).sort()).toEqual(IDS);
    for (const id of IDS) expect(teams[id], id).toEqual(expected(id));
  });

  it("défis collectifs dans l'ordre fixé et avancement exact", () => {
    const { collective, progress } = computeGamification(input());
    expect(collective).toEqual([
      { code: "personne_banc", state: "failed" },
      { code: "zero_forfait", state: "won" },
      { code: "dans_les_temps", state: "pending" },
      { code: "tous_presents", state: "not_offered" },
      { code: "suspense", state: "won" },
    ]);
    expect(progress).toEqual({ played: 12, planned: 12 });
  });

  it("équipe absente de teamStatus omise ; Remontada non proposée omise", () => {
    const five = input();
    delete five.results.teamStatus.F;
    const { teams } = computeGamification(five);
    expect(Object.keys(teams).sort()).toEqual(["A", "B", "C", "D", "E"]);
    expect(teams.A.map((c) => c.code)).toEqual(CODES.filter((c) => c !== "remontada"));
  });
});

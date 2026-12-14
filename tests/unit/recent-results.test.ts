import { describe, expect, it } from "vitest";
import { recentResults } from "@/lib/results/recent";

type R = Parameters<typeof recentResults>[0][number];
const result = (matchId: string, workshopId: string, round: number, teamIds: string[]): R =>
  ({
    matchId,
    phase: "rotation",
    round,
    breakIndex: null,
    workshopId,
    updatedAt: "2030-06-20T07:05:00+00:00",
    teams: teamIds.map((teamId) => ({ teamId })),
  }) as unknown as R;

const slots = {
  r1: { label: "Tour 1", start: "2030-06-20T07:00:00+00:00" },
  r2: { label: "Tour 2", start: "2030-06-20T07:20:00+00:00" },
};

describe("recentResults", () => {
  const results = [result("m1", "w1", 1, ["a", "b"]), result("m2", "w2", 2, ["a", "c"])];

  it("équipe : ses rencontres, la plus récente d'abord", () => {
    expect(recentResults(results, { teamId: "a" }, slots, [], 5).map((r) => r.matchId)).toEqual(["m2", "m1"]);
  });

  it("atelier fermé : ses résultats sont retirés (comme le classement et l'écran géant)", () => {
    expect(recentResults(results, { teamId: "a" }, slots, ["w2"], 5).map((r) => r.matchId)).toEqual(["m1"]);
    expect(recentResults(results, { workshopId: "w2" }, slots, ["w2"], 5)).toEqual([]);
    expect(recentResults(results, { workshopId: "w2" }, slots, [], 5).map((r) => r.matchId)).toEqual(["m2"]);
  });

  it("limite", () => {
    expect(recentResults(results, { teamId: "a" }, slots, [], 1).map((r) => r.matchId)).toEqual(["m2"]);
  });
});

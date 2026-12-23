import { describe, expect, it } from "vitest";
import { decideWinner, matchScore, type PeriodResult } from "@/domain/finals/score";
import { DEFAULT_FINAL_TEMPLATES } from "@/domain/finals/templates";

const wp = (winner: "a" | "b" | null): PeriodResult => ({
  mode: "winner_point",
  scoreA: null,
  scoreB: null,
  winner,
});
const sc = (a: number | null, b: number | null): PeriodResult => ({
  mode: "score",
  scoreA: a,
  scoreB: b,
  winner: null,
});

describe("matchScore", () => {
  it("gabarit finale : Panna a, urbain b, basket 12–9, foot 3–4 (1+12+3 contre 1+9+4)", () => {
    expect(matchScore([wp("a"), wp("b"), sc(12, 9), sc(3, 4)])).toEqual({
      a: 16,
      b: 14,
      complete: true,
    });
    expect(DEFAULT_FINAL_TEMPLATES.final.map((p) => p.mode)).toEqual([
      "winner_point",
      "winner_point",
      "score",
      "score",
    ]);
  });

  it("période non saisie : cumul partiel, incomplet", () => {
    expect(matchScore([sc(2, 1), sc(null, null)])).toEqual({
      a: 2,
      b: 1,
      complete: false,
    });
    expect(matchScore([wp("a"), wp(null)])).toEqual({
      a: 1,
      b: 0,
      complete: false,
    });
  });

  it("point au vainqueur : période nulle enregistrée par deux scores égaux", () => {
    expect(matchScore([{ mode: "winner_point", scoreA: 0, scoreB: 0, winner: null }])).toEqual({
      a: 0,
      b: 0,
      complete: true,
    });
  });

  it("score à moitié saisi : incomplet, ne compte pas", () => {
    expect(matchScore([sc(3, null)])).toEqual({ a: 0, b: 0, complete: false });
  });

  it("aucune période : incomplet", () => {
    expect(matchScore([])).toEqual({ a: 0, b: 0, complete: false });
  });
});

describe("decideWinner", () => {
  const ctx = {
    seedA: 3,
    seedB: 2,
    tableWinner: null,
    extraAdded: false,
  } as const;

  it("cumul différent : le plus haut gagne, quelle que soit la règle", () => {
    for (const rule of ["preliminary_rank", "sudden_death", "extra_time"] as const) {
      expect(decideWinner({ a: 5, b: 4 }, rule, ctx)).toBe("a");
      expect(decideWinner({ a: 1, b: 4 }, rule, ctx)).toBe("b");
    }
  });

  it("preliminary_rank : meilleure tête de série", () => {
    expect(decideWinner({ a: 2, b: 2 }, "preliminary_rank", ctx)).toBe("b");
    expect(
      decideWinner({ a: 2, b: 2 }, "preliminary_rank", {
        ...ctx,
        seedA: 1,
        seedB: 4,
      }),
    ).toBe("a");
  });

  it("sudden_death : la table désigne", () => {
    expect(decideWinner({ a: 2, b: 2 }, "sudden_death", ctx)).toBe("needs_table");
    expect(
      decideWinner({ a: 2, b: 2 }, "sudden_death", {
        ...ctx,
        tableWinner: "a",
      }),
    ).toBe("a");
  });

  it("extra_time : prolongation puis table", () => {
    expect(decideWinner({ a: 2, b: 2 }, "extra_time", ctx)).toBe("needs_extra");
    expect(decideWinner({ a: 2, b: 2 }, "extra_time", { ...ctx, tableWinner: "b" })).toBe("needs_extra");
    expect(decideWinner({ a: 2, b: 2 }, "extra_time", { ...ctx, extraAdded: true })).toBe("needs_table");
    expect(
      decideWinner({ a: 2, b: 2 }, "extra_time", {
        ...ctx,
        extraAdded: true,
        tableWinner: "b",
      }),
    ).toBe("b");
    expect(decideWinner({ a: 3, b: 2 }, "extra_time", { ...ctx, extraAdded: true })).toBe("a");
  });
});

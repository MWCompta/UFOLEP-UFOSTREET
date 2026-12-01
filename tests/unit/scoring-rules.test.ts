import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { parseScoringRule, UFOSTREET_DEFAULT_RULES } from "@/domain/scoring/rules";

describe("barèmes par défaut UFOSTREET", () => {
  it("reprennent le livret", () => {
    expect(UFOSTREET_DEFAULT_RULES.versus).toEqual({ type: "versus", win: 4, draw: 2, loss: 2 });
    expect(UFOSTREET_DEFAULT_RULES.cooperation).toEqual({ type: "cooperation", success: 4, failure: 2 });
    expect(UFOSTREET_DEFAULT_RULES.winners).toEqual({ type: "winners", winner: 3, other: 0 });
    expect(UFOSTREET_DEFAULT_RULES.ranking).toEqual({ type: "ranking", places: [6, 4, 3], others: 2 });
    expect(UFOSTREET_DEFAULT_RULES.contract).toEqual({ type: "contract", fulfilled: 6, failed: 0 });
  });

  it("sont tous valides", () => {
    for (const rule of Object.values(UFOSTREET_DEFAULT_RULES)) {
      expect(parseScoringRule(rule)).toEqual(rule);
    }
  });
});

describe("parseScoringRule", () => {
  it("refuse un point négatif", () => {
    expect(() => parseScoringRule({ type: "versus", win: -1, draw: 0, loss: 0 })).toThrow(ZodError);
  });
  it("refuse un point > 100 ou non entier", () => {
    expect(() => parseScoringRule({ type: "versus", win: 101, draw: 0, loss: 0 })).toThrow(ZodError);
    expect(() => parseScoringRule({ type: "versus", win: 1.5, draw: 0, loss: 0 })).toThrow(ZodError);
  });
  it("refuse un classement sans places ou croissant", () => {
    expect(() => parseScoringRule({ type: "ranking", places: [], others: 0 })).toThrow(ZodError);
    expect(() => parseScoringRule({ type: "ranking", places: [3, 4], others: 0 })).toThrow(ZodError);
  });
  it("accepte un classement décroissant au sens large", () => {
    expect(parseScoringRule({ type: "ranking", places: [4, 4, 1], others: 0 })).toEqual({
      type: "ranking", places: [4, 4, 1], others: 0,
    });
  });
  it("accepte tieCountsAsWin", () => {
    expect(parseScoringRule({ type: "winners", winner: 3, other: 0, tieCountsAsWin: true }))
      .toMatchObject({ tieCountsAsWin: true });
  });
  it("refuse un type inconnu", () => {
    expect(() => parseScoringRule({ type: "inconnu" })).toThrow(ZodError);
  });
});

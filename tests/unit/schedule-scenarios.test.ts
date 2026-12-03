import { describe, expect, it } from "vitest";
import { buildDays, scenarioAvailable } from "@/domain/schedule/scenarios";
import type { Scenario } from "@/domain/schedule/types";

const base = { categoryIds: ["c1", "c2", "c3"], rotationWorkshops: 7 };
const input = (
  startsOn: string,
  endsOn: string,
  extra: Record<string, unknown> = {},
) => ({
  ...base,
  startsOn,
  endsOn,
  ...extra,
});

describe("buildDays", () => {
  it("single_day : 1 jour, n tours, début par défaut 09:30", () => {
    const d = buildDays("single_day", input("2026-06-20", "2026-06-21"));
    expect(d).toEqual([
      {
        dayIndex: 1,
        date: "2026-06-20",
        startTime: "09:30",
        targetEndTime: null,
        roundCount: 7,
        categoryIds: null,
      },
    ]);
  });

  it("respecte l'heure de début fournie", () => {
    const d = buildDays(
      "single_day",
      input("2026-06-20", "2026-06-20", { startTime: "13:30" }),
    );
    expect(d[0].startTime).toBe("13:30");
  });

  it("split_two_days : ceil puis floor", () => {
    const d = buildDays("split_two_days", input("2026-06-20", "2026-06-21"));
    expect(d.map((x) => x.roundCount)).toEqual([4, 3]);
    expect(d.map((x) => x.date)).toEqual(["2026-06-20", "2026-06-21"]);
    expect(d.map((x) => x.dayIndex)).toEqual([1, 2]);
  });

  it("rotation_then_finals : n tours puis 0 tour", () => {
    const d = buildDays(
      "rotation_then_finals",
      input("2026-06-20", "2026-06-21"),
    );
    expect(d.map((x) => x.roundCount)).toEqual([7, 0]);
  });

  it("category_per_day : un jour par catégorie", () => {
    const d = buildDays("category_per_day", input("2026-06-20", "2026-06-22"));
    expect(d.map((x) => x.categoryIds)).toEqual([["c1"], ["c2"], ["c3"]]);
    expect(d.map((x) => x.roundCount)).toEqual([7, 7, 7]);
    expect(d.map((x) => x.date)).toEqual([
      "2026-06-20",
      "2026-06-21",
      "2026-06-22",
    ]);
  });

  it("category_per_day : catégories en surplus sur le dernier jour", () => {
    const d = buildDays("category_per_day", input("2026-06-20", "2026-06-21"));
    expect(d.map((x) => x.categoryIds)).toEqual([["c1"], ["c2", "c3"]]);
  });

  it("category_per_day : pas plus de jours que de catégories", () => {
    const d = buildDays("category_per_day", {
      ...input("2026-06-20", "2026-06-25"),
      categoryIds: ["c1", "c2"],
    });
    expect(d).toHaveLength(2);
  });

  it("full_each_day : chaque jour n tours, toutes catégories", () => {
    const d = buildDays("full_each_day", input("2026-06-20", "2026-06-22"));
    expect(d.map((x) => x.roundCount)).toEqual([7, 7, 7]);
    expect(d.every((x) => x.categoryIds === null)).toBe(true);
  });

  it("jamais au-delà de endsOn, même à cheval sur un changement de mois", () => {
    const scenarios: Scenario[] = [
      "split_two_days",
      "rotation_then_finals",
      "category_per_day",
      "full_each_day",
    ];
    for (const s of scenarios) {
      const d = buildDays(s, input("2026-06-30", "2026-07-01"));
      expect(d.length).toBeLessThanOrEqual(2);
      expect(d.at(-1)!.date <= "2026-07-01").toBe(true);
    }
    expect(
      buildDays("full_each_day", input("2026-06-30", "2026-07-01")).map(
        (x) => x.date,
      ),
    ).toEqual(["2026-06-30", "2026-07-01"]);
  });

  it("un scénario multi-jours sur un tournoi d'un jour se limite à ce jour", () => {
    for (const s of [
      "split_two_days",
      "rotation_then_finals",
      "category_per_day",
      "full_each_day",
    ] as Scenario[]) {
      const d = buildDays(s, input("2026-06-20", "2026-06-20"));
      expect(d).toHaveLength(1);
      expect(d[0].roundCount).toBe(7);
    }
  });
});

describe("scenarioAvailable", () => {
  it("single_day toujours disponible", () => {
    expect(scenarioAvailable("single_day", 1, 1)).toBe(true);
  });

  it("multi-jours indisponible sur un tournoi d'un jour", () => {
    for (const s of [
      "split_two_days",
      "rotation_then_finals",
      "full_each_day",
      "category_per_day",
    ] as Scenario[]) {
      expect(scenarioAvailable(s, 1, 3)).toBe(false);
      expect(scenarioAvailable(s, 2, 3)).toBe(true);
    }
  });

  it("category_per_day demande au moins 2 catégories", () => {
    expect(scenarioAvailable("category_per_day", 2, 1)).toBe(false);
    expect(scenarioAvailable("category_per_day", 2, 2)).toBe(true);
    expect(scenarioAvailable("full_each_day", 2, 1)).toBe(true);
  });
});

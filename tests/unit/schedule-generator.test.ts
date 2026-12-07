import { describe, expect, it } from "vitest";
import {
  capacityNotice,
  generateRotation,
  type RotationInput,
} from "@/domain/schedule/generator";
import { evaluateRotation } from "@/domain/schedule/quality";
import { createRng } from "@/domain/schedule/random";
import type {
  PlannedMatch,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const teams = (count: number, categoryId = "c1", from = 1): TeamRef[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${categoryId}-t${from + i}`,
    number: from + i,
    name: `Équipe ${from + i}`,
    categoryId,
    status: "confirmed",
  }));

const workshops = (count: number, ruleTypes: string[] = []): WorkshopRef[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `w${i + 1}`,
    label: `Atelier ${i + 1}`,
    locationLabel: `Terrain ${i + 1}`,
    ruleType: ruleTypes[i] ?? "versus",
    durationMinutes: 10,
    inRotation: true,
    isRupture: false,
    ruptureFormat: "together",
  }));

const rounds = (count: number): RotationInput["rounds"] =>
  Array.from({ length: count }, (_, i) => ({
    round: i + 1,
    categoryIds: null,
  }));

/**
 * Cas sans solution de coût nul : la recherche épuise son budget
 * d'itérations ; un effort réduit garde la suite rapide.
 */
const LOW_EFFORT = 0.25;

function input(partial: Partial<RotationInput>): RotationInput {
  return {
    rounds: rounds(8),
    teams: teams(8),
    workshops: workshops(8),
    oddTeamMode: "bye",
    seed: 42,
    ...partial,
  };
}

function run(i: RotationInput) {
  const started = Date.now();
  const { matches, truncated } = generateRotation(i);
  const ms = Date.now() - started;
  // Arrêt sur budget d'itérations, jamais sur la coupure de sécurité.
  expect(truncated).toBe(false);
  const quality = evaluateRotation(matches, i);
  return { matches, quality, ms };
}

const byRound = (matches: PlannedMatch[], round: number) =>
  matches.filter((m) => m.round === round);

describe("createRng", () => {
  it("est déterministe et reste dans [0, 1[", () => {
    const a = createRng(7);
    const b = createRng(7);
    const xs = Array.from({ length: 100 }, () => a());
    expect(Array.from({ length: 100 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(createRng(8)()).not.toBe(xs[0]);
  });
});

// Les cas sont bornés par des budgets d'itérations ; ce délai ne sert que
// de garde-fou, très au-dessus du pire cas mesuré.
describe("generateRotation", { timeout: 30_000 }, () => {
  it("lève NO_ROTATION_WORKSHOP sans atelier en rotation", () => {
    const ws = workshops(2).map((w) => ({ ...w, inRotation: false }));
    expect(() => generateRotation(input({ workshops: ws }))).toThrow(
      "NO_ROTATION_WORKSHOP",
    );
  });

  it("Lunéville : 16 équipes, 8 ateliers, 12 tours — aucune répétition, < 5 s", () => {
    const i = input({
      teams: teams(16),
      rounds: rounds(12),
    });
    const { matches, quality, ms } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(quality.repeatedPairs).toBe(0);
    expect(quality.unvisited).toEqual([]);
    expect(quality.visitsMin).toBeGreaterThanOrEqual(1);
    expect(quality.visitsMax).toBeLessThanOrEqual(2);
    for (let r = 1; r <= 12; r++) {
      const ids = byRound(matches, r).flatMap((m) =>
        m.teams.map((t) => t.teamId),
      );
      expect(new Set(ids).size).toBe(16);
    }
    expect(matches.every((m) => m.phase === "rotation")).toBe(true);
    expect(ms).toBeLessThan(5000);
  });

  // tours = ateliers est le cas difficile (plan de Howell) : plusieurs
  // graines, pour ne pas dépendre d'un tirage favorable.
  for (const n of [8, 10, 12, 14]) {
    for (const r of [8, 12]) {
      const seeds = r === 8 ? [1, 2, 3, 4, 5, 6] : [42];
      for (const seed of seeds) {
        it(`${n} équipes, 8 ateliers, ${r} tours, graine ${seed}`, () => {
          const { quality } = run(
            input({ teams: teams(n), rounds: rounds(r), seed }),
          );
          expect(quality.hardViolations).toEqual([]);
          expect(quality.unvisited).toEqual([]);
          expect(quality.visitsMax - quality.visitsMin).toBeLessThanOrEqual(
            r % 8 === 0 ? 0 : 1,
          );
          if (r <= n - 1) expect(quality.repeatedPairs).toBe(0);
        });
      }
    }
  }

  // Cas qui passent le filtre « minorant atteignable » sans que la
  // recherche l'atteigne : l'escalade doit rester bornée (temps borné par
  // les itérations, jamais par la coupure de sécurité de 10 s).
  it("16 équipes, 8 ateliers, 15 tours : escalade bornée, sans coupure", () => {
    const { ms } = run(
      input({
        teams: teams(16),
        workshops: workshops(8),
        rounds: rounds(15),
        seed: 1,
      }),
    );
    expect(ms).toBeLessThan(5000);
  });

  // 8 × 8 (8 tours > n − 1, minorant : 4 répétitions) : petit problème,
  // recherche élargie ; minorant atteint sur chacune des 40 graines.
  it("8 équipes, 8 tours : minorant atteint sur 40 graines", () => {
    const missed: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const result = generateRotation(input({ seed }));
      expect(result.truncated).toBe(false);
      if (!result.reachedLowerBound) missed.push(seed);
    }
    expect(missed).toEqual([]);
  });

  it("4 équipes, 3 ateliers, 3 tours (minorant inatteignable) : rapide", () => {
    const { ms } = run(
      input({ teams: teams(4), workshops: workshops(3), rounds: rounds(3) }),
    );
    expect(ms).toBeLessThan(500);
  });

  it("un effort nul, négatif ou invalide garde une recherche minimale", () => {
    for (const effort of [0, -1, Number.NaN]) {
      const { quality } = run(
        input({ teams: teams(10), rounds: rounds(8), effort }),
      );
      expect(quality.unvisited).toEqual([]);
      expect(quality.repeatedPairs).toBe(0);
    }
  });

  it("9 équipes, mode bye : une équipe au repos par tour, repos équilibrés", () => {
    const { matches, quality } = run(
      input({ teams: teams(9), rounds: rounds(8) }),
    );
    expect(quality.hardViolations).toEqual([]);
    expect(quality.restsPerRound).toBe(1);
    expect(quality.restsMax - quality.restsMin).toBeLessThanOrEqual(1);
    expect(quality.repeatedPairs).toBe(0);
    for (let r = 1; r <= 8; r++) {
      expect(byRound(matches, r)).toHaveLength(4);
      expect(byRound(matches, r).every((m) => m.teams.length === 2)).toBe(true);
    }
  });

  it("9 équipes, mode trio, un atelier ranking : une rencontre à 3 par tour, sur l'atelier non versus", () => {
    const ws = workshops(8, ["versus", "versus", "ranking"]);
    const { matches, quality } = run(
      input({
        teams: teams(9),
        rounds: rounds(8),
        workshops: ws,
        oddTeamMode: "trio",
        effort: LOW_EFFORT,
      }),
    );
    expect(quality.hardViolations).toEqual([]);
    expect(quality.restsMax).toBe(0);
    for (let r = 1; r <= 8; r++) {
      const trios = byRound(matches, r).filter((m) => m.teams.length === 3);
      expect(trios).toHaveLength(1);
      expect(trios[0].workshopId).toBe("w3");
    }
  });

  it("mode trio sans atelier compatible : repli sur une équipe au repos", () => {
    const { matches, quality } = run(
      input({
        teams: teams(9),
        oddTeamMode: "trio",
      }),
    );
    expect(quality.hardViolations).toEqual([]);
    expect(matches.every((m) => m.teams.length === 2)).toBe(true);
    expect(quality.restsPerRound).toBe(1);
  });

  it("deux catégories (10 + 6) partagent 8 ateliers sans rencontre mixte", () => {
    const i = input({
      teams: [...teams(10, "a"), ...teams(6, "b", 11)],
      effort: LOW_EFFORT,
      rounds: rounds(8),
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    const cat = new Map(i.teams.map((t) => [t.id, t.categoryId]));
    for (const m of matches) {
      expect(m.teams.every((t) => cat.get(t.teamId) === m.categoryId)).toBe(
        true,
      );
    }
    for (let r = 1; r <= 8; r++) {
      const ws = byRound(matches, r).map((m) => m.workshopId);
      expect(ws).toHaveLength(8);
      expect(new Set(ws).size).toBe(8);
    }
    expect(quality.unvisited).toEqual([]);
  });

  it("20 équipes, 8 ateliers : 4 équipes au repos par tour, repos équilibrés", () => {
    const i = input({
      teams: teams(20),
      rounds: rounds(10),
    });
    expect(capacityNotice(i)).toEqual({
      restingPerRound: 4,
      workshopsUnreachable: false,
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(quality.restsPerRound).toBe(4);
    expect(quality.restsMax - quality.restsMin).toBeLessThanOrEqual(1);
    for (let r = 1; r <= 10; r++) expect(byRound(matches, r)).toHaveLength(8);
  });

  it("capacityNotice signale les ateliers inaccessibles (moins de tours que d'ateliers)", () => {
    expect(capacityNotice(input({ rounds: rounds(6) }))).toEqual({
      restingPerRound: 0,
      workshopsUnreachable: true,
    });
    expect(
      capacityNotice(input({ teams: teams(9), rounds: rounds(8) })),
    ).toEqual({ restingPerRound: 1, workshopsUnreachable: true });
    expect(
      capacityNotice(input({ teams: teams(9), rounds: rounds(9) })),
    ).toEqual({ restingPerRound: 1, workshopsUnreachable: false });
  });

  it("catégorie à une équipe : aucune rencontre pour elle, sans erreur", () => {
    const i = input({
      teams: [...teams(8), ...teams(1, "solo", 9)],
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(matches.some((m) => m.categoryId === "solo")).toBe(false);
    expect(matches).toHaveLength(32);
  });

  it("ne fait jouer que les catégories du tour", () => {
    const i = input({
      teams: [...teams(8, "a"), ...teams(8, "b", 9)],
      rounds: [
        ...Array.from({ length: 8 }, (_, k) => ({
          round: k + 1,
          categoryIds: ["a"],
        })),
        ...Array.from({ length: 8 }, (_, k) => ({
          round: k + 9,
          categoryIds: ["b"],
        })),
      ],
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(
      matches.every((m) => (m.round! <= 8 ? "a" : "b") === m.categoryId),
    ).toBe(true);
    expect(quality.unvisited).toEqual([]);
  });

  it("full_each_day : chaque atelier visité chaque jour, avoidOpponents respecté", () => {
    const all = teams(12);
    const avoid: [string, string][] = [
      [all[0].id, all[1].id],
      [all[2].id, all[3].id],
    ];
    const i = input({
      teams: all,
      rounds: Array.from({ length: 16 }, (_, k) => ({
        round: k + 1,
        categoryIds: null,
        resetVisits: k === 8,
      })),
      avoidOpponents: avoid,
      effort: LOW_EFFORT,
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(quality.unvisited).toEqual([]);
    for (const day of [
      [1, 8],
      [9, 16],
    ]) {
      const dayMatches = matches.filter(
        (m) => m.round! >= day[0] && m.round! <= day[1],
      );
      for (const t of all) {
        const seen = new Set(
          dayMatches
            .filter((m) => m.teams.some((x) => x.teamId === t.id))
            .map((m) => m.workshopId),
        );
        expect(seen.size).toBe(8);
      }
    }
    for (const [a, b] of avoid) {
      const met = matches.some(
        (m) =>
          m.teams.some((t) => t.teamId === a) &&
          m.teams.some((t) => t.teamId === b),
      );
      expect(met).toBe(false);
    }
  });

  it("même graine → même résultat, même sans atteindre le minorant ; graine différente → autre rotation", () => {
    // 10 + 6 équipes : le minorant de répétitions n'est pas atteint, la
    // recherche va au bout de son budget d'itérations.
    const i = input({
      teams: [...teams(10, "a"), ...teams(6, "b", 11)],
      effort: LOW_EFFORT,
      rounds: rounds(8),
    });
    const a = generateRotation(i);
    expect(a.truncated).toBe(false);
    expect(a.reachedLowerBound).toBe(false);
    expect(generateRotation(i)).toEqual(a);
    expect(generateRotation({ ...i, seed: 43 }).matches).not.toEqual(a.matches);
  });

  it("les visites d'ateliers priment sur avoidOpponents", () => {
    // 4 équipes, 1 atelier, 2 tours : chaque équipe doit jouer une fois ;
    // éviter toutes les rencontres de t1 l'empêcherait de visiter l'atelier.
    const all = teams(4);
    const i = input({
      teams: all,
      workshops: workshops(1),
      rounds: rounds(2),
      effort: LOW_EFFORT,
      avoidOpponents: [
        [all[0].id, all[1].id],
        [all[0].id, all[2].id],
        [all[0].id, all[3].id],
      ],
    });
    const { matches, quality } = run(i);
    expect(quality.hardViolations).toEqual([]);
    expect(quality.unvisited).toEqual([]);
    expect(
      matches.some((m) => m.teams.some((t) => t.teamId === all[0].id)),
    ).toBe(true);
  });

  it("positions numérotées à partir de 1", () => {
    const { matches } = generateRotation(input({}));
    for (const m of matches) {
      expect(m.teams.map((t) => t.position)).toEqual(
        m.teams.map((_, k) => k + 1),
      );
    }
  });
});

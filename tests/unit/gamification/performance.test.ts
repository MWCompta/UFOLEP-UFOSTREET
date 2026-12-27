import { describe, expect, it } from "vitest";
import { computeGamification } from "@/domain/gamification/compute";
import { buildInput, type FixtureSpec, type SlotKey } from "./fixture";

/**
 * Gros tournoi : 4 groupes, chaque équipe joue une rencontre par tour.
 * `entered` : tours saisis ; le calcul tourne côté serveur (Workers) et dans le navigateur.
 */
function bigTournament(teamCount: number, rounds: number, entered: number, closed: boolean) {
  const groups = 4;
  const teams = Array.from({ length: teamCount }, (_, i) => ({ id: `t${i}`, group: `g${i % groups}` }));
  const slots = Array.from({ length: rounds }, (_, i) => `r${i + 1}` as SlotKey);
  const matches: FixtureSpec["matches"] = [];
  const results: FixtureSpec["results"] = [];
  for (let r = 1; r <= rounds; r++) {
    for (let g = 0; g < groups; g++) {
      const ids = teams.filter((_, i) => i % groups === g).map((t) => t.id);
      for (let k = 0; k + 1 < ids.length; k += 2) {
        const [a, b] = [ids[(k + r) % ids.length], ids[(k + r + 1) % ids.length]];
        const slot = `r${r}` as SlotKey;
        matches.push({ slot, workshop: `w${k / 2}`, teams: [a, b] });
        if (r <= entered) {
          results.push({ slot, workshop: `w${k / 2}`, outcomes: { [a]: "W", [b]: "L" }, goals: { [a]: 2, [b]: 1 } });
        }
      }
    }
  }
  return buildInput({ teams, slots, matches, results, closed, launched: slots.slice(0, entered) });
}

/** Meilleur temps sur quelques calculs (le premier chauffe le JIT). */
function bestTime(run: () => void): number {
  run();
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

// Bornes fixées loin des deux côtés : le calcul linéaire mesure ~19 ms (240 × 12 clos) et ~15 ms
// (200 × 10 en cours) sur un poste de développement, environ trois fois plus sur la CI ; le coût
// quadratique d'avant l'index mesurait ~200 ms et ~260 ms sur le même poste. Sur 60 × 12 l'écart
// était trop faible pour une borne fiable (15,2 ms sur la CI pour une borne de 15 ms).
describe("computeGamification sur un gros tournoi", () => {
  it("240 équipes × 12 tours, tournoi clos", () => {
    const input = bigTournament(240, 12, 12, true);
    expect(bestTime(() => computeGamification(input))).toBeLessThan(150);
  });

  it("200 équipes × 10 tours, tournoi en cours", () => {
    const input = bigTournament(200, 10, 8, false);
    expect(bestTime(() => computeGamification(input))).toBeLessThan(150);
  });
});

describe("index des rencontres comptées", () => {
  it("est recalculé quand l'entrée change après un premier calcul", () => {
    const input = bigTournament(8, 3, 2, false);
    computeGamification(input);
    input.results.results.push({ ...input.results.results[0], round: 3 });
    input.live!.closedWorkshopIds = ["w1"];
    expect(computeGamification(input)).toEqual(computeGamification(structuredClone(input)));
  });
});

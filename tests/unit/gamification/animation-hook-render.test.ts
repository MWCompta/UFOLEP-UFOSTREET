import { describe, expect, it, vi } from "vitest";
import type { GamificationState } from "@/domain/gamification/types";

/**
 * Rendu minimal d'un hook sans DOM : `useState` remplacé par une cellule par appel ; une mise à jour
 * faite pendant le rendu relance le rendu, comme React (« informations des rendus précédents »).
 */
const harness = vi.hoisted(() => {
  const cells: unknown[] = [];
  let index = 0;
  let pending = false;
  let updates = 0;
  return {
    useState<T>(init: T | (() => T)): [T, (v: T) => void] {
      const i = index++;
      if (cells.length <= i) cells.push(typeof init === "function" ? (init as () => T)() : init);
      return [
        cells[i] as T,
        (v: T) => {
          cells[i] = v;
          pending = true;
          updates++;
        },
      ];
    },
    /** Un rendu (et ses relances) ; renvoie le résultat final et le nombre de mises à jour faites. */
    render<R>(fn: () => R): { result: R; updates: number } {
      updates = 0;
      let result: R;
      let passes = 0;
      do {
        if (++passes > 25) throw new Error("trop de rendus");
        pending = false;
        index = 0;
        result = fn();
      } while (pending);
      return { result, updates };
    },
  };
});

vi.mock("react", async (importOriginal) => ({ ...(await importOriginal<typeof import("react")>()), useState: harness.useState }));

const { useChallengeAnimations } = await import("@/components/screen/useChallengeAnimations");

const state = (muraille: "pending" | "won"): GamificationState => ({
  teams: { A: [{ code: "muraille", state: muraille }] },
  collective: [],
  progress: { played: 0, planned: 1 },
});

describe("useChallengeAnimations (rendu)", () => {
  it("une mise à jour par changement d'entrée, aucune sinon ; même tableau pendant toute l'animation", () => {
    const T0 = 1_000_000;
    const base = state("pending");
    const won = state("won");
    const render = (s: GamificationState, now: number, blocked = false) =>
      harness.render(() => useChallengeAnimations(s, { now, blocked, ready: true }));

    expect(render(base, T0)).toEqual({ result: null, updates: 0 });
    // Mêmes entrées : pas de mise à jour.
    expect(render(base, T0).updates).toBe(0);

    const start = render(won, T0 + 1_000);
    expect(start.updates).toBe(1);
    expect(start.result?.map((g) => g.code)).toEqual(["muraille"]);

    const again = render(won, T0 + 1_000);
    expect(again.updates).toBe(0);
    expect(again.result).toBe(start.result);

    const later = render(won, T0 + 5_000);
    expect(later.updates).toBe(1);
    expect(later.result).toBe(start.result);

    const done = render(won, T0 + 1_000 + 9_000);
    expect(done).toEqual({ result: null, updates: 1 });
  });
});

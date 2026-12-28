import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetFreeMatchRequest, freeMatchRequestId } from "@/lib/results/free-match-request";

const scope = { tournamentId: "t", breakId: "b", workshopId: "w" };

/** Mémoire de session minimale (les tests tournent sans navigateur). */
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe.each([
  ["avec la mémoire de session", memoryStorage],
  ["sans mémoire de session", () => undefined],
])("identifiant de demande d'une rencontre libre, %s", (_, storage) => {
  afterEach(() => {
    forgetFreeMatchRequest(scope, ["1", "2"]);
    vi.unstubAllGlobals();
  });

  it("le même pour la même sélection (réouverture du dialogue, quel que soit l'ordre)", () => {
    vi.stubGlobal("sessionStorage", storage());
    const first = freeMatchRequestId(scope, ["1", "2"]);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(freeMatchRequestId(scope, ["2", "1"])).toBe(first);
  });

  it("un autre pour une autre sélection, un autre atelier ou un autre bloc", () => {
    vi.stubGlobal("sessionStorage", storage());
    const first = freeMatchRequestId(scope, ["1", "2"]);
    expect(freeMatchRequestId(scope, ["1", "3"])).not.toBe(first);
    expect(freeMatchRequestId({ ...scope, workshopId: "x" }, ["1", "2"])).not.toBe(first);
    expect(freeMatchRequestId({ ...scope, breakId: "x" }, ["1", "2"])).not.toBe(first);
  });

  it("un nouveau après une création confirmée (revanche)", () => {
    vi.stubGlobal("sessionStorage", storage());
    const first = freeMatchRequestId(scope, ["1", "2"]);
    forgetFreeMatchRequest(scope, ["2", "1"]);
    expect(freeMatchRequestId(scope, ["1", "2"])).not.toBe(first);
  });
});

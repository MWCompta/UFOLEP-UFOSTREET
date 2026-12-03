import { describe, expect, it } from "vitest";
import { pickReferent, proposeTeams } from "@/domain/tournament/team-proposal";

const agents = (n: number, categoryId = "c1", prefix = "a") =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, categoryId }));
const sizes = (r: ReturnType<typeof proposeTeams>) => r.map((g) => g.members.length);

describe("proposeTeams", () => {
  it("12 joueur·ses, min 5, max 8 : 2 équipes de 6", () => {
    expect(sizes(proposeTeams(agents(12), 5, 8))).toEqual([6, 6]);
  });

  it("4 joueur·ses, min 5 : une seule équipe de 4", () => {
    expect(sizes(proposeTeams(agents(4), 5, 8))).toEqual([4]);
  });

  it("17 joueur·ses, min 5, max 6 : 3 équipes (6, 6, 5)", () => {
    expect(sizes(proposeTeams(agents(17), 5, 6))).toEqual([6, 6, 5]);
  });

  it("ajoute une équipe quand le max serait dépassé", () => {
    // 13 / floor(13/5)=2 → 7 > 6 : 3 équipes (5, 4, 4)
    const r = proposeTeams(agents(13), 5, 6);
    expect(sizes(r)).toEqual([5, 4, 4]);
    expect(Math.max(...sizes(r))).toBeLessThanOrEqual(6);
  });

  it("répartit au tour par tour (ordre d'inscription conservé dans chaque équipe)", () => {
    const [g1, g2] = proposeTeams(agents(10), 5, 8);
    expect(g1.members).toEqual(["a0", "a2", "a4", "a6", "a8"]);
    expect(g2.members).toEqual(["a1", "a3", "a5", "a7", "a9"]);
  });

  it("ne mélange jamais deux catégories", () => {
    const input = [...agents(7, "c1", "x"), ...agents(6, "c2", "y")];
    const r = proposeTeams(input, 5, 8);
    for (const g of r) {
      const prefix = g.categoryId === "c1" ? "x" : "y";
      expect(g.members.every((m) => m.startsWith(prefix))).toBe(true);
    }
    expect(r.filter((g) => g.categoryId === "c1")).toHaveLength(1);
    expect(r.filter((g) => g.categoryId === "c2")).toHaveLength(1);
  });

  it("aucun doublon ni perte, tailles différant d'au plus 1, jamais au-dessus du max", () => {
    for (let n = 1; n <= 60; n += 1) {
      const r = proposeTeams(agents(n), 5, 7);
      const all = r.flatMap((g) => g.members);
      expect(all).toHaveLength(n);
      expect(new Set(all).size).toBe(n);
      const s = sizes(r);
      expect(Math.max(...s) - Math.min(...s)).toBeLessThanOrEqual(1);
      expect(Math.max(...s)).toBeLessThanOrEqual(7);
    }
  });

  it("aucune joueuse : aucune équipe", () => {
    expect(proposeTeams([], 5, 8)).toEqual([]);
  });

  it("minimum de 1 et maximum incohérent : reste utilisable", () => {
    expect(sizes(proposeTeams(agents(3), 1, 1))).toEqual([1, 1, 1]);
    expect(sizes(proposeTeams(agents(3), 0, 0))).toEqual([1, 1, 1]);
  });
});

describe("pickReferent", () => {
  it("adulte d'abord, sinon premier inscrit, null si vide", () => {
    expect(pickReferent([{ id: "a", isMinor: true }, { id: "b", isMinor: false }, { id: "c", isMinor: false }])?.id).toBe("b");
    expect(pickReferent([{ id: "a", isMinor: true }, { id: "b", isMinor: true }])?.id).toBe("a");
    expect(pickReferent([])).toBeNull();
  });
});

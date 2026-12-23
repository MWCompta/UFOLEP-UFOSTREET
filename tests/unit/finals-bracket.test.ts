import { describe, expect, it } from "vitest";
import { buildBracket, type PlannedFinal, type Source } from "@/domain/finals/bracket";

const noOpts = { thirdPlace: false, placementMatches: false };
const seed = (s: number): Source => ({ kind: "seed", seed: s });
const pair = (m: PlannedFinal) => [m.a, m.b];

describe("buildBracket", () => {
  it("finale seule : 1 contre 2", () => {
    const { matches, byes } = buildBracket("final", 2, noOpts);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      label: "Finale",
      places: [1, 2],
      template: "final",
      round: 1,
      stage: "main",
    });
    expect(pair(matches[0])).toEqual([seed(1), seed(2)]);
    expect(byes).toEqual([]);
  });

  it("demi-finales à 4 avec petite finale", () => {
    const { matches, byes } = buildBracket("semis", 4, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(matches.map((m) => m.label)).toEqual(["Demi-finale 1", "Demi-finale 2", "Finale", "Petite finale"]);
    expect(pair(matches[0])).toEqual([seed(1), seed(4)]);
    expect(pair(matches[1])).toEqual([seed(2), seed(3)]);
    expect(pair(matches[2])).toEqual([
      { kind: "winner", match: 0 },
      { kind: "winner", match: 1 },
    ]);
    expect(pair(matches[3])).toEqual([
      { kind: "loser", match: 0 },
      { kind: "loser", match: 1 },
    ]);
    expect(matches[2]).toMatchObject({
      places: [1, 2],
      template: "final",
      stage: "main",
      round: 2,
    });
    expect(matches[3]).toMatchObject({
      places: [3, 4],
      template: "final",
      stage: "third",
      round: 2,
    });
    expect(matches[0]).toMatchObject({
      places: null,
      template: "main",
      round: 1,
    });
    expect(matches.map((m) => m.index)).toEqual([0, 1, 2, 3]);
    expect(byes).toEqual([]);
  });

  it("demi-finales sans petite finale par défaut", () => {
    expect(buildBracket("semis", 4, noOpts).matches).toHaveLength(3);
  });

  it("demi-finales à 3 : tête de série 1 exemptée, une demi-finale 2–3, pas de petite finale", () => {
    const { matches, byes } = buildBracket("semis", 3, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(matches.map((m) => m.label)).toEqual(["Demi-finale 1", "Finale"]);
    expect(pair(matches[0])).toEqual([seed(2), seed(3)]);
    expect(pair(matches[1])).toEqual([seed(1), { kind: "winner", match: 0 }]);
    expect(byes).toEqual([{ seed: 1, toMatch: 1, side: "a" }]);
    expect(matches.some((m) => m.stage === "third")).toBe(false);
  });

  it("demi-finales à 2 : finale seule", () => {
    const { matches } = buildBracket("semis", 2, {
      thirdPlace: true,
      placementMatches: false,
    });
    expect(matches.map((m) => m.label)).toEqual(["Finale"]);
  });

  it("quarts à 8 avec classement 5–8 et petite finale", () => {
    const { matches, byes } = buildBracket("quarters", 8, {
      thirdPlace: true,
      placementMatches: true,
    });
    const quarters = matches.slice(0, 4);
    expect(quarters.map(pair)).toEqual([
      [seed(1), seed(8)],
      [seed(4), seed(5)],
      [seed(2), seed(7)],
      [seed(3), seed(6)],
    ]);
    expect(quarters.map((m) => m.label)).toEqual([
      "Quart de finale 1",
      "Quart de finale 2",
      "Quart de finale 3",
      "Quart de finale 4",
    ]);
    const semis = matches.filter((m) => m.label.startsWith("Demi"));
    expect(semis.map(pair)).toEqual([
      [
        { kind: "winner", match: 0 },
        { kind: "winner", match: 1 },
      ],
      [
        { kind: "winner", match: 2 },
        { kind: "winner", match: 3 },
      ],
    ]);
    const byLabel = (l: string) => matches.find((m) => m.label === l)!;
    expect(byLabel("Petite finale").places).toEqual([3, 4]);
    expect(byLabel("Match pour la 5e place")).toMatchObject({
      places: [5, 6],
      stage: "placement",
    });
    expect(byLabel("Match pour la 7e place")).toMatchObject({
      places: [7, 8],
      stage: "placement",
    });
    const p1 = byLabel("Match de classement 5–8 n°1");
    expect(pair(p1)).toEqual([
      { kind: "loser", match: 0 },
      { kind: "loser", match: 1 },
    ]);
    expect(p1.places).toBeNull();
    expect(matches).toHaveLength(4 + 2 + 1 + 1 + 2 + 1 + 1);
    expect(byes).toEqual([]);
    // Toute source renvoie à une rencontre précédente.
    for (const m of matches) {
      for (const s of pair(m)) if (s.kind !== "seed") expect(s.match).toBeLessThan(m.index);
    }
  });

  it("quarts sans option de classement : pas de match 5–8", () => {
    const { matches } = buildBracket("quarters", 8, noOpts);
    expect(matches).toHaveLength(7);
    expect(matches.every((m) => m.stage === "main")).toBe(true);
  });

  it("quarts à 6 : têtes de série 1 et 2 exemptées, 5e place entre les deux perdants", () => {
    const { matches, byes } = buildBracket("quarters", 6, {
      thirdPlace: false,
      placementMatches: true,
    });
    expect(matches.slice(0, 2).map(pair)).toEqual([
      [seed(4), seed(5)],
      [seed(3), seed(6)],
    ]);
    expect(byes.map((b) => b.seed).sort()).toEqual([1, 2]);
    const semis = matches.filter((m) => m.label.startsWith("Demi"));
    expect(semis.map(pair)).toEqual([
      [seed(1), { kind: "winner", match: 0 }],
      [seed(2), { kind: "winner", match: 1 }],
    ]);
    const fifth = matches.find((m) => m.label === "Match pour la 5e place")!;
    expect(pair(fifth)).toEqual([
      { kind: "loser", match: 0 },
      { kind: "loser", match: 1 },
    ]);
    expect(matches.some((m) => m.label.includes("7e"))).toBe(false);
    expect(matches).toHaveLength(2 + 2 + 1 + 1);
  });

  it("quarts à 7 : 7e place sans adversaire, pas de match 7e", () => {
    const { matches, byes } = buildBracket("quarters", 7, {
      thirdPlace: false,
      placementMatches: true,
    });
    expect(byes.map((b) => b.seed)).toEqual([1]);
    expect(matches.filter((m) => m.stage === "main" && m.round === 1)).toHaveLength(3);
    expect(matches.some((m) => m.label.includes("7e"))).toBe(false);
    expect(matches.find((m) => m.label === "Match pour la 5e place")).toBeDefined();
  });

  it("quarts à 5 : un seul quart, aucune rencontre de classement", () => {
    const { matches } = buildBracket("quarters", 5, {
      thirdPlace: false,
      placementMatches: true,
    });
    expect(matches.filter((m) => m.stage === "placement")).toHaveLength(0);
    expect(pair(matches[0])).toEqual([seed(4), seed(5)]);
  });

  it("quarts à 4 : le tableau se réduit à des demi-finales", () => {
    const { matches } = buildBracket("quarters", 4, noOpts);
    expect(matches.map((m) => m.label)).toEqual(["Demi-finale 1", "Demi-finale 2", "Finale"]);
  });

  it("tableau complet à 5 : taille 8, trois exemptions", () => {
    const { matches, byes } = buildBracket("full_bracket", 5, noOpts);
    expect(byes.map((b) => b.seed).sort()).toEqual([1, 2, 3]);
    expect(pair(matches[0])).toEqual([seed(4), seed(5)]);
    expect(matches.filter((m) => m.round === 1)).toHaveLength(1);
    expect(matches).toHaveLength(4);
    expect(matches[matches.length - 1].label).toBe("Finale");
    // 2 contre 3 directement en demi-finale.
    const semi = matches.find((m) => pair(m).every((s) => s.kind === "seed") && m.round === 2)!;
    expect(pair(semi)).toEqual([seed(2), seed(3)]);
    expect(semi.label).toBe("Demi-finale 2");
  });

  it("tableau complet à 12 : taille 16, huitièmes pour 5 à 12", () => {
    const { matches, byes } = buildBracket("full_bracket", 12, noOpts);
    expect(byes.map((b) => b.seed).sort((x, y) => x - y)).toEqual([1, 2, 3, 4]);
    expect(matches.filter((m) => m.round === 1)).toHaveLength(4);
    expect(matches.filter((m) => m.round === 1).every((m) => m.label.startsWith("Huitième de finale"))).toBe(true);
    expect(matches).toHaveLength(11);
  });

  it("classement pour tous à 6", () => {
    const { matches, byes } = buildBracket("placement_all", 6, noOpts);
    expect(matches.map((m) => m.label)).toEqual(["Finale", "Petite finale", "Match pour la 5e place"]);
    expect(matches.map((m) => m.places)).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    expect(matches.map((m) => m.template)).toEqual(["final", "final", "main"]);
    expect(byes).toEqual([]);
  });

  it("classement pour tous à 5 : la dernière équipe n'a pas de rencontre", () => {
    const { matches } = buildBracket("placement_all", 5, noOpts);
    expect(matches).toHaveLength(2);
    expect(matches.flatMap(pair)).not.toContainEqual(seed(5));
  });

  it("poule finale à 4 : 6 rencontres, 3 rondes, chaque paire une fois", () => {
    const { matches } = buildBracket("final_pool", 4, noOpts);
    expect(matches).toHaveLength(6);
    expect(new Set(matches.map((m) => m.round))).toEqual(new Set([1, 2, 3]));
    expect(matches.every((m) => m.stage === "pool" && m.places === null)).toBe(true);
    expect(matches[0].label).toBe("Poule — ronde 1");
    const pairs = matches.map((m) => [(m.a as { seed: number }).seed, (m.b as { seed: number }).seed].join("-"));
    expect(new Set(pairs).size).toBe(6);
    for (let r = 1; r <= 3; r++) {
      const seeds = matches
        .filter((m) => m.round === r)
        .flatMap((m) => [m.a, m.b].map((s) => (s as { seed: number }).seed));
      expect(new Set(seeds).size).toBe(4);
    }
  });

  it("poule finale à 5 : 10 rencontres, une équipe au repos à chaque ronde", () => {
    const { matches } = buildBracket("final_pool", 5, noOpts);
    expect(matches).toHaveLength(10);
    expect(new Set(matches.map((m) => m.round)).size).toBe(5);
    for (let r = 1; r <= 5; r++) expect(matches.filter((m) => m.round === r)).toHaveLength(2);
  });

  it("moins de 2 qualifiés : aucune rencontre", () => {
    expect(buildBracket("semis", 1, noOpts)).toEqual({ matches: [], byes: [] });
    expect(buildBracket("final_pool", 1, noOpts)).toEqual({
      matches: [],
      byes: [],
    });
  });
});

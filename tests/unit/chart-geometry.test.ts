import { describe, expect, it } from "vitest";
import { endLabel, lineSegments, niceTicks, radarPoints, truncateLabel, wrapLabel } from "@/lib/stats/chart-geometry";

describe("radarPoints", () => {
  it("place le premier axe en haut, les autres dans le sens horaire, un axe null au centre", () => {
    const [a, b, c] = radarPoints([1, 0.5, null], 100);
    expect(a.x).toBeCloseTo(0);
    expect(a.y).toBeCloseTo(-100);
    expect(Math.hypot(b.x, b.y)).toBeCloseTo(50);
    expect(b.x).toBeGreaterThan(0);
    expect(b.y).toBeGreaterThan(0);
    expect(c).toEqual({ x: 0, y: 0 });
  });

  it("sans axe : aucun point", () => {
    expect(radarPoints([], 100)).toEqual([]);
  });

  it("borne les valeurs entre 0 et 1", () => {
    const [a, b] = radarPoints([1.5, -1], 100);
    expect(a.y).toBeCloseTo(-100);
    expect(Math.hypot(b.x, b.y)).toBeCloseTo(0);
  });
});

describe("niceTicks", () => {
  it("maximum nul : un seul repère", () => {
    expect(niceTicks(0)).toEqual([0]);
  });

  it("repères entiers et ronds couvrant le maximum", () => {
    expect(niceTicks(1)).toEqual([0, 1]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(20)).toEqual([0, 5, 10, 15, 20]);
    expect(niceTicks(230)).toEqual([0, 100, 200, 300]);
  });
});

describe("lineSegments", () => {
  it("coupe la ligne aux valeurs absentes", () => {
    expect(lineSegments([1, 2, null, 3, null, null, 4])).toEqual([
      [
        { index: 0, value: 1 },
        { index: 1, value: 2 },
      ],
      [{ index: 3, value: 3 }],
      [{ index: 6, value: 4 }],
    ]);
    expect(lineSegments([null])).toEqual([]);
  });
});

describe("wrapLabel", () => {
  it("coupe entre les mots, deux lignes au plus", () => {
    expect(wrapLabel("Tir", 13)).toEqual(["Tir"]);
    expect(wrapLabel("Adresse et précision", 13)).toEqual(["Adresse et", "précision"]);
    expect(wrapLabel("Coopération collective entre tous les membres", 13)).toEqual(["Coopération", "collective…"]);
    expect(wrapLabel("Anticonstitutionnellement", 13)).toEqual(["Anticonstitu…"]);
  });

  it("coupe aussi après un trait d'union, gardé en fin de ligne (familles du catalogue)", () => {
    expect(wrapLabel("Sport-Citoyenneté", 12)).toEqual(["Sport-", "Citoyenneté"]);
    expect(wrapLabel("Sport-Santé", 12)).toEqual(["Sport-Santé"]);
    expect(wrapLabel("Freestyle imposé", 12)).toEqual(["Freestyle", "imposé"]);
    expect(wrapLabel("Cultures urbaines", 12)).toEqual(["Cultures", "urbaines"]);
    expect(wrapLabel("Jeu sport-citoyen", 12)).toEqual(["Jeu sport-", "citoyen"]);
  });
});

describe("endLabel", () => {
  it("numéro de la série seule, « ×N » pour des ex æquo (largeur bornée)", () => {
    expect(endLabel([3])).toBe("3");
    expect(endLabel([5, 6])).toBe("×2");
    expect(endLabel(Array.from({ length: 16 }, (_, i) => i + 1))).toBe("×16");
  });
});

describe("truncateLabel", () => {
  it("tronque avec « … » au-delà de la longueur maximale", () => {
    expect(truncateLabel("12 ans", 10)).toBe("12 ans");
    expect(truncateLabel("abcdefghij", 10)).toBe("abcdefghij");
    expect(truncateLabel("abcdefghijk", 10)).toBe("abcdefghi…");
    expect(truncateLabel("Saint Jean de la Ruelle", 12)).toBe("Saint Jean…");
  });
});

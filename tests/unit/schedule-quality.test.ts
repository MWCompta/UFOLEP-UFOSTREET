import { describe, expect, it } from "vitest";
import luneville from "../../docs/references/rotation-luneville-2026-16-equipes-8-ateliers-12-tours.json";
import { evaluateRotation } from "@/domain/schedule/quality";
import type {
  PlannedMatch,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const team = (n: number, categoryId = "c1"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status: "confirmed",
});

const workshop = (i: number, ruleType = "versus"): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: `Terrain ${i}`,
  ruleType,
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});

const match = (
  round: number,
  w: number,
  teamNumbers: number[],
  categoryId = "c1",
): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId: `w${w}`,
  groupId: categoryId,
  teams: teamNumbers.map((n, i) => ({ teamId: `t${n}`, position: i + 1 })),
});

const rounds = (count: number, extra: Record<number, object> = {}) =>
  Array.from({ length: count }, (_, i) => ({
    round: i + 1,
    categoryIds: null,
    ...extra[i + 1],
  }));

describe("evaluateRotation — matrice Lunéville 2026", () => {
  const tours = luneville.tours as number[][][];
  const matches = tours.flatMap((pairs, r) =>
    pairs.map((pair, w) => match(r + 1, w + 1, pair)),
  );
  const input = {
    rounds: rounds(tours.length),
    teams: Array.from({ length: luneville.equipes }, (_, i) => team(i + 1)),
    workshops: luneville.ateliers.map((_, i) => workshop(i + 1)),
  };

  it("0 violation dure, 0 répétition, 1 à 2 passages par atelier, aucun repos", () => {
    const q = evaluateRotation(matches, input);
    expect(q.hardViolations).toEqual([]);
    expect(q.repeatedPairs).toBe(0);
    expect(q.unvisited).toEqual([]);
    expect(q.visitsMin).toBe(1);
    expect(q.visitsMax).toBe(2);
    expect(q.restsMin).toBe(0);
    expect(q.restsMax).toBe(0);
    expect(q.restsPerRound).toBe(0);
  });
});

describe("evaluateRotation — détection", () => {
  const teams = [1, 2, 3, 4].map((n) => team(n));
  const workshops = [workshop(1), workshop(2, "ranking")];

  it("signale atelier inconnu ou hors rotation, catégorie absente du tour, équipe inconnue", () => {
    const off = { ...workshop(3), inRotation: false };
    const q = evaluateRotation(
      [
        match(1, 9, [1, 2]),
        match(1, 3, [3, 4]),
        match(2, 1, [1, 99]),
        match(2, 2, [5, 6], "c2"),
      ],
      {
        rounds: [
          { round: 1, categoryIds: ["c1"] },
          { round: 2, categoryIds: ["c1"] },
        ],
        teams: [...teams, team(5, "c2"), team(6, "c2")],
        workshops: [...workshops, off],
      },
    );
    const text = q.hardViolations.join("\n");
    expect(q.hardViolations).toHaveLength(4);
    expect(text).toMatch(/atelier inconnu \(w9\)/);
    expect(text).toMatch(/Atelier 3 n'est pas en rotation/);
    expect(text).toMatch(/équipe inconnue \(t99\)/);
    expect(text).toMatch(/ne joue pas à ce tour/);
  });

  it("compte les adversaires rencontrés plusieurs fois", () => {
    const q = evaluateRotation(
      [
        match(1, 1, [1, 2]),
        match(1, 2, [3, 4]),
        match(2, 1, [2, 1]),
        match(2, 2, [3, 4]),
        match(3, 2, [1, 2]),
        match(3, 1, [3, 4]),
      ],
      { rounds: rounds(3), teams, workshops },
    );
    expect(q.repeatedPairs).toBe(4);
    expect(q.hardViolations).toEqual([]);
  });

  it("signale une équipe deux fois dans un tour et un atelier occupé deux fois", () => {
    const q = evaluateRotation([match(1, 1, [1, 2]), match(1, 1, [3, 1])], {
      rounds: rounds(1),
      teams,
      workshops,
    });
    expect(q.hardViolations).toHaveLength(2);
    expect(q.hardViolations.join(" ")).toMatch(/Équipe 1/);
    expect(q.hardViolations.join(" ")).toMatch(/Atelier 1/);
  });

  it("signale une rencontre entre catégories et une rencontre à trois sur un atelier versus", () => {
    const q = evaluateRotation([match(1, 1, [1, 2, 3]), match(1, 2, [4, 5])], {
      rounds: rounds(1),
      teams: [...teams, team(5, "c2")],
      workshops,
    });
    expect(q.hardViolations).toHaveLength(2);
  });

  it("une rencontre à trois sur un atelier non versus est valide", () => {
    const q = evaluateRotation([match(1, 2, [1, 2, 3])], {
      rounds: rounds(1),
      teams,
      workshops,
    });
    expect(q.hardViolations).toEqual([]);
    expect(q.restsPerRound).toBe(1);
    expect(q.restsMin).toBe(0);
    expect(q.restsMax).toBe(1);
  });

  it("liste les ateliers non visités, jour par jour avec resetVisits", () => {
    const q = evaluateRotation(
      [
        match(1, 1, [1, 2]),
        match(1, 2, [3, 4]),
        match(2, 2, [1, 2]),
        match(2, 1, [3, 4]),
        // jour 2 : les mêmes ateliers qu'au tour 1 seulement
        match(3, 1, [1, 4]),
        match(3, 2, [2, 3]),
      ],
      { rounds: rounds(3, { 3: { resetVisits: true } }), teams, workshops },
    );
    expect(q.unvisited).toEqual([
      { teamId: "t1", workshopId: "w2" },
      { teamId: "t2", workshopId: "w1" },
      { teamId: "t3", workshopId: "w1" },
      { teamId: "t4", workshopId: "w2" },
    ]);
    expect(q.visitsMin).toBe(0);
    expect(q.visitsMax).toBe(1);
  });

  it("ignore les catégories qui ne jouent pas au tour et celles d'une seule équipe", () => {
    const q = evaluateRotation([match(1, 1, [1, 2]), match(1, 2, [3, 4])], {
      rounds: [{ round: 1, categoryIds: ["c1"] }],
      teams: [...teams, team(5, "c2"), team(6, "c3"), team(7, "c3")],
      workshops,
    });
    expect(q.hardViolations).toEqual([]);
    expect(q.restsMax).toBe(0);
    expect(q.unvisited).toHaveLength(4);
  });
});

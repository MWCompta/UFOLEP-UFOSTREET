import { describe, expect, it } from "vitest";
import { generateRotation, type RotationInput } from "@/domain/schedule/generator";
import { evaluateRotation } from "@/domain/schedule/quality";
import type { PlannedMatch, TeamRef, WorkshopRef } from "@/domain/schedule/types";

const teams = (count: number, from = 1): TeamRef[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `t${from + i}`,
    number: from + i,
    name: `Équipe ${from + i}`,
    categoryId: "c1",
    groupId: "c1",
    status: "confirmed",
  }));

const workshops = (count: number): WorkshopRef[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `w${i + 1}`,
    label: `Atelier ${i + 1}`,
    locationLabel: "",
    ruleType: "versus",
    durationMinutes: 10,
    inRotation: true,
    isRupture: false,
    ruptureFormat: "together",
  }));

const rounds = (from: number, to: number): RotationInput["rounds"] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ round: from + i, categoryIds: null }));

const match = (round: number, workshopId: string, ...ids: string[]): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId,
  groupId: "c1",
  teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })),
});

/** Méthode du cercle : 8 équipes, tours 1 à `count`, ateliers décalés à chaque tour. */
function circleHistory(count: number): PlannedMatch[] {
  const ids = teams(8).map((t) => t.id);
  const matches: PlannedMatch[] = [];
  for (let r = 0; r < count; r++) {
    const others = ids.slice(1);
    const rotated = [ids[0], ...others.map((_, k) => others[(k + r) % others.length])];
    for (let k = 0; k < 4; k++) matches.push(match(r + 1, `w${((k + r) % 4) + 1}`, rotated[k], rotated[7 - k]));
  }
  return matches;
}

const pairs = (matches: PlannedMatch[]) =>
  matches.map((m) =>
    m.teams
      .map((t) => t.teamId)
      .sort()
      .join("|"),
  );

describe("generateRotation avec un passé figé", { timeout: 30_000 }, () => {
  it("ne place que les tours fournis (≥ 5) quand 4 tours sont passés", () => {
    const result = generateRotation({
      rounds: rounds(5, 8),
      teams: teams(8),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 7,
      history: { matches: circleHistory(4) },
    });
    expect(result.truncated).toBe(false);
    expect(result.matches).toHaveLength(16);
    expect(result.matches.every((m) => m.round! >= 5)).toBe(true);
  });

  it("ne répète aucune paire déjà rencontrée quand une alternative existe (8 équipes, 4 ateliers)", () => {
    // Le passé est le début d'une rotation complète : une suite sans
    // répétition et aux visites équilibrées existe donc toujours.
    const complete = (total: number) =>
      generateRotation({
        rounds: rounds(1, total),
        teams: teams(8),
        workshops: workshops(4),
        oddTeamMode: "bye",
        seed: 11,
      }).matches;
    // 7 tours : un tournoi complet, aucune répétition nécessaire.
    const past = complete(7).filter((m) => m.round! <= 3);
    const seven = generateRotation({
      rounds: rounds(4, 7),
      teams: teams(8),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 11,
      history: { matches: past },
    });
    const met = new Set(pairs(past));
    expect(pairs(seven.matches).filter((p) => met.has(p))).toEqual([]);
    expect(new Set(pairs(seven.matches)).size).toBe(16);

    // 8 tours : 32 rencontres pour 28 paires, 4 répétitions au minimum, pas plus.
    const input: RotationInput = {
      rounds: rounds(5, 8),
      teams: teams(8),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 11,
      history: { matches: complete(8).filter((m) => m.round! <= 4) },
    };
    const eight = generateRotation(input);
    expect(evaluateRotation(eight.matches, input).repeatedPairs).toBe(4);
    expect(eight.reachedLowerBound).toBe(true);
  });

  it("une équipe ajoutée visite des ateliers différents, les autres complètent leurs visites", () => {
    // 7 équipes, 4 ateliers, 4 tours : une équipe au repos et un atelier libre par tour.
    const past = generateRotation({
      rounds: rounds(1, 4),
      teams: teams(7),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 3,
    }).matches;
    const input: RotationInput = {
      rounds: rounds(5, 8),
      teams: teams(8),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 3,
      history: { matches: past },
    };
    const result = generateRotation(input);
    const added = result.matches.filter((m) => m.teams.some((t) => t.teamId === "t8")).map((m) => m.workshopId);
    expect(added).toHaveLength(4);
    expect(new Set(added).size).toBe(4);
    const quality = evaluateRotation(result.matches, input);
    expect(quality.hardViolations).toEqual([]);
    expect(quality.unvisited).toEqual([]);
  });

  it("le minorant tient compte des ateliers qu'une équipe arrivée tard ne peut plus visiter", () => {
    // 7 équipes jouent 5 tours ; t8 arrive pour les 2 derniers : il lui
    // manquera forcément 2 des 4 ateliers, et la recherche doit le savoir
    // (sinon elle ne s'arrête qu'à la fin de son budget, minorant manqué).
    const past = generateRotation({
      rounds: rounds(1, 7),
      teams: teams(7),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 1,
    }).matches.filter((m) => m.round! <= 5);
    const input: RotationInput = {
      rounds: rounds(6, 7),
      teams: teams(8),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 1,
      history: { matches: past },
    };
    const result = generateRotation(input);
    expect(result.truncated).toBe(false);
    expect(result.reachedLowerBound).toBe(true);
    const quality = evaluateRotation(result.matches, input);
    expect(quality.unvisited.map((u) => u.teamId)).toEqual(["t8", "t8"]);
    expect(quality.repeatedPairs).toBe(0);
  });

  it("même entrée, même sortie", () => {
    const input: RotationInput = {
      rounds: rounds(5, 8),
      teams: teams(9),
      workshops: workshops(4),
      oddTeamMode: "bye",
      seed: 21,
      history: { matches: circleHistory(4) },
    };
    expect(generateRotation(input)).toEqual(generateRotation(input));
  });
});

describe("evaluateRotation avec un passé figé", () => {
  const input = { rounds: rounds(2, 2), teams: teams(4), workshops: workshops(2) };
  const future = [match(2, "w1", "t1", "t2"), match(2, "w2", "t3", "t4")];

  it("compte une répétition entre le passé et la suite", () => {
    const past = [match(1, "w1", "t1", "t2"), match(1, "w2", "t3", "t4")];
    expect(evaluateRotation(future, input).repeatedPairs).toBe(0);
    expect(evaluateRotation(future, { ...input, history: { matches: past } }).repeatedPairs).toBe(2);
  });

  it("compte les visites et les repos du passé, pas ceux d'une équipe absente", () => {
    // Tour 1 : t1-t2 sur w2, t3 au repos ; tour 2 : t2-t3 sur w1, t1 au repos ;
    // t4 n'était pas là (ses deux tours ne sont pas des repos).
    const past = [match(1, "w2", "t1", "t2"), match(2, "w1", "t2", "t3")];
    const later = { ...input, rounds: rounds(3, 3), history: { matches: past } };
    const quality = evaluateRotation([match(3, "w1", "t1", "t2"), match(3, "w2", "t3", "t4")], later);
    expect(quality.unvisited).toEqual([{ teamId: "t4", workshopId: "w1" }]);
    expect(quality.repeatedPairs).toBe(1);
    expect(quality.restsMin).toBe(0);
    expect(quality.restsMax).toBe(1);
    expect(quality.hardViolations).toEqual([]);
  });
});

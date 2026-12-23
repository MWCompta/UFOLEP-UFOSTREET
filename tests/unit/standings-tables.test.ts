import { describe, expect, it } from "vitest";
import type { StandingRow } from "@/domain/ranking/standings";
import type { PublicFinals, PublicFinalsCategory } from "@/lib/finals/schemas";
import {
  categoryTags,
  groupStandingsView,
  snapshotPlayGroups,
  standingsGroups,
  standingsTables,
} from "@/lib/results/standings-tables";

const row = (rank: number, i: number, categoryId: string): StandingRow => ({
  rank,
  teamId: `t${i}`,
  number: i,
  name: `Équipe ${i}`,
  categoryId,
  points: 20 - i,
  bonus: 0,
  played: 3,
  wins: 1,
  draws: 1,
  losses: 1,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
});

// Mixte + Féminine fusionnées (groupe g), U15 seule.
const merged = [
  { id: "mixte", label: "Mixte", groupId: "g" },
  { id: "feminine", label: "Féminine", groupId: "g" },
  { id: "u15", label: "U15", groupId: "u15" },
];
const solo = [
  { id: "mixte", label: "Mixte", groupId: "mixte" },
  { id: "feminine", label: "Féminine", groupId: "feminine" },
];
const groupRows = [row(1, 1, "mixte"), row(2, 2, "feminine"), row(2, 3, "mixte"), row(4, 4, "feminine"), row(5, 5, "feminine")];

describe("standingsGroups / categoryTags / snapshotPlayGroups", () => {
  it("groupe fusionné : nom « Mixte + Féminine », badges de ses catégories seulement", () => {
    expect(standingsGroups(merged)).toEqual([
      { id: "g", label: "Mixte + Féminine", categoryIds: ["mixte", "feminine"] },
      { id: "u15", label: "U15", categoryIds: ["u15"] },
    ]);
    expect([...categoryTags(merged).entries()]).toEqual([
      ["mixte", { label: "Mixte", colorIndex: 0 }],
      ["feminine", { label: "Féminine", colorIndex: 1 }],
    ]);
    expect(snapshotPlayGroups(merged)).toEqual([{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: false }]);
    expect(snapshotPlayGroups(merged, [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true }])).toEqual([
      { id: "g", categoryIds: ["mixte", "feminine"], finalsMerged: true },
    ]);
  });

  it("sans fusion : un groupe par catégorie, aucun badge, aucun groupe fusionné", () => {
    expect(standingsGroups(solo).map((g) => [g.id, g.label])).toEqual([
      ["mixte", "Mixte"],
      ["feminine", "Féminine"],
    ]);
    expect(categoryTags(solo).size).toBe(0);
    expect(snapshotPlayGroups(solo)).toEqual([]);
  });
});

describe("standingsTables", () => {
  it("groupe fusionné : un tableau « Mixte + Féminine », badge de catégorie par ligne", () => {
    const tables = standingsTables(merged, { g: groupRows, u15: [row(1, 9, "u15")] });
    expect(tables.map((t) => [t.groupId, t.label])).toEqual([
      ["g", "Mixte + Féminine"],
      ["u15", "U15"],
    ]);
    expect(tables[0].rows.map((r) => [r.teamId, r.rank, r.category?.label])).toEqual([
      ["t1", 1, "Mixte"],
      ["t2", 2, "Féminine"],
      ["t3", 2, "Mixte"],
      ["t4", 4, "Féminine"],
      ["t5", 5, "Féminine"],
    ]);
    expect(tables[1].rows[0].category).toBeNull();
  });

  it("sans fusion : un tableau par catégorie, lignes inchangées, sans badge ; groupe absent : vide", () => {
    const a = [row(1, 1, "mixte"), row(1, 2, "mixte"), row(3, 3, "mixte")];
    const tables = standingsTables(solo, { mixte: a });
    expect(tables).toEqual([
      { groupId: "mixte", label: "Mixte", rows: a.map((r) => ({ ...r, category: null })) },
      { groupId: "feminine", label: "Féminine", rows: [] },
    ]);
  });
});

describe("groupStandingsView", () => {
  /** Finale jouée (places 1 et 2) entre `a` (vainqueur) et `b`, tableau de l'unité `unitId`. */
  const finalOf = (unitId: string, a: string, b: string, categoryOf: (t: string) => string): PublicFinalsCategory => ({
    categoryId: unitId,
    unitId,
    label: unitId,
    seeds: [a, b].map((teamId, i) => ({ seed: i + 1, teamId, prelimRank: i + 1, categoryId: categoryOf(teamId) })),
    matches: [
      {
        id: `${unitId}-f`,
        idx: 0,
        round: 1,
        stage: "main",
        label: "Finale",
        teamA: a,
        teamB: b,
        sourceA: { kind: "seed", seed: 1 },
        sourceB: { kind: "seed", seed: 2 },
        places: [1, 2],
        winner: a,
        decidedBy: "score",
        forfeitTeam: null,
        shootoutA: null,
        shootoutB: null,
        done: true,
        periods: [],
      },
    ],
  });
  const finals = (finalsMerged: boolean, categories: PublicFinalsCategory[]): PublicFinals => ({
    seeding: "ranking",
    versus: { win: 4, draw: 2, loss: 2, tieCountsAsWin: false },
    groups: [{ id: "g", categoryIds: ["mixte", "feminine"], finalsMerged }],
    categories,
  });
  const categoryOf = (t: string) => groupRows.find((r) => r.teamId === t)!.categoryId;
  const group = standingsGroups(merged)[0];
  const view = (filter: string | null, f: PublicFinals | null) =>
    groupStandingsView({ group, rows: groupRows, filter, categories: merged, finals: f, tieBreakers: [] });
  const ranks = (v: ReturnType<typeof view>) => v.rows.map((r) => `${r.teamId}:${r.finalPlace ?? r.rank}`);

  it("sans fusion : lignes et titre de la catégorie, sans badge ; final après sa phase finale", () => {
    const rows = [row(1, 1, "mixte"), row(1, 2, "mixte"), row(3, 3, "mixte")];
    const mixte = standingsGroups(solo)[0];
    const prelim = groupStandingsView({ group: mixte, rows, filter: null, categories: solo, finals: null, tieBreakers: [] });
    expect(prelim).toEqual({
      label: "Mixte",
      final: false,
      units: [{ id: "mixte", label: "Mixte", groupId: "mixte", isGroup: false, categoryIds: ["mixte"] }],
      rows: rows.map((r) => ({ ...r, category: null })),
    });
    const f: PublicFinals = { ...finals(false, [finalOf("mixte", "t3", "t1", () => "mixte")]), groups: [] };
    const done = groupStandingsView({ group: mixte, rows, filter: null, categories: solo, finals: f, tieBreakers: [] });
    expect(done.final).toBe(true);
    expect(done.rows.map((r) => `${r.teamId}:${r.finalPlace}`)).toEqual(["t3:1", "t1:2", "t2:3"]);
  });

  it("première phase seulement, sans filtre : classement préliminaire du groupe, badges, une unité par catégorie", () => {
    const f = finals(false, [finalOf("feminine", "t4", "t2", categoryOf)]);
    const v = view(null, f);
    expect(v.final).toBe(false);
    expect(v.label).toBe("Mixte + Féminine");
    expect(v.units.map((u) => u.id)).toEqual(["mixte", "feminine"]);
    expect(ranks(v)).toEqual(["t1:1", "t2:2", "t3:2", "t4:4", "t5:5"]);
    expect(v.rows.map((r) => r.category?.label)).toEqual(["Mixte", "Féminine", "Mixte", "Féminine", "Féminine"]);
  });

  it("première phase seulement, filtre Féminine après sa phase finale : places finales de Féminine", () => {
    const v = view("feminine", finals(false, [finalOf("feminine", "t4", "t2", categoryOf)]));
    expect(v.final).toBe(true);
    expect(v.label).toBe("Féminine");
    expect(v.units.map((u) => u.id)).toEqual(["feminine"]);
    expect(ranks(v)).toEqual(["t4:1", "t2:2", "t5:3"]);
    expect(v.rows.every((r) => r.category === null)).toBe(true);
  });

  it("fusionné jusqu'à la fin, filtre Féminine avant la phase finale : rangs renumérotés dans la catégorie", () => {
    const v = view("feminine", finals(true, []));
    expect(v.final).toBe(false);
    expect(v.units.map((u) => u.id)).toEqual(["g"]);
    expect(ranks(v)).toEqual(["t2:1", "t4:2", "t5:3"]);
  });

  it("fusionné jusqu'à la fin, filtre Féminine après la phase finale : places du groupe gardées", () => {
    const v = view("feminine", finals(true, [finalOf("g", "t4", "t1", categoryOf)]));
    expect(v.final).toBe(true);
    // Places du groupe : t4 1er, t1 2e, puis t2 et t3 (2e ex æquo préliminaire) 3e, t5 5e.
    expect(ranks(v)).toEqual(["t4:1", "t2:3", "t5:5"]);
    // Sans filtre : tout le groupe, avec badges.
    const all = view(null, finals(true, [finalOf("g", "t4", "t1", categoryOf)]));
    expect(ranks(all)).toEqual(["t4:1", "t1:2", "t2:3", "t3:3", "t5:5"]);
    expect(all.rows[0].category?.label).toBe("Féminine");
  });
});

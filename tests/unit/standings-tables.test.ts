import { describe, expect, it } from "vitest";
import type { StandingRow } from "@/domain/ranking/standings";
import { categoryTags, snapshotPlayGroups, standingsGroups, standingsTables } from "@/lib/results/standings-tables";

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

  it("filtre Féminine : seulement le groupe, rangs renumérotés dans la catégorie, points inchangés", () => {
    const [table, ...rest] = standingsTables(merged, { g: groupRows }, "feminine");
    expect(rest).toEqual([]);
    expect(table.label).toBe("Féminine");
    expect(table.rows.map((r) => [r.teamId, r.rank, r.points, r.category])).toEqual([
      ["t2", 1, 18, null],
      ["t4", 2, 16, null],
      ["t5", 3, 15, null],
    ]);
  });

  it("sans fusion : un tableau par catégorie, lignes inchangées, sans badge ; groupe absent : vide", () => {
    const a = [row(1, 1, "mixte"), row(1, 2, "mixte"), row(3, 3, "mixte")];
    const tables = standingsTables(solo, { mixte: a });
    expect(tables).toEqual([
      { groupId: "mixte", label: "Mixte", rows: a.map((r) => ({ ...r, category: null })) },
      { groupId: "feminine", label: "Féminine", rows: [] },
    ]);
    expect(standingsTables(solo, { mixte: a }, "mixte")).toEqual([tables[0]]);
  });
});

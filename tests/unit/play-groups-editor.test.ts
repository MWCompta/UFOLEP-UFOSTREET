import { describe, expect, it } from "vitest";
import type { PlayGroup } from "@/domain/schedule/groups";
import type { ScheduleDay } from "@/domain/schedule/types";
import {
  allGroups,
  categoryBadgeClass,
  composeGroups,
  dayCategoriesLabel,
  expandGroupDays,
  groupNames,
  sameComposition,
} from "@/lib/tournaments/play-groups";

const CATEGORIES = [
  { id: "mixte", label: "Mixte" },
  { id: "feminine", label: "Féminine" },
  { id: "u15", label: "U15" },
];
const MERGED: PlayGroup = { id: "g-mf", categoryIds: ["feminine", "mixte"], finalsMerged: false };

describe("allGroups", () => {
  it("sans fusion : un groupe seul par catégorie, d'identifiant celui de la catégorie", () => {
    expect(allGroups(CATEGORIES, [])).toEqual([
      { id: "mixte", categoryIds: ["mixte"], finalsMerged: false },
      { id: "feminine", categoryIds: ["feminine"], finalsMerged: false },
      { id: "u15", categoryIds: ["u15"], finalsMerged: false },
    ]);
  });

  it("groupe fusionné : catégories dans l'ordre sort_order, groupes dans l'ordre de leur première catégorie", () => {
    expect(allGroups(CATEGORIES, [MERGED])).toEqual([
      { id: "g-mf", categoryIds: ["mixte", "feminine"], finalsMerged: false },
      { id: "u15", categoryIds: ["u15"], finalsMerged: false },
    ]);
  });
});

describe("composeGroups", () => {
  it("regroupe 2 catégories sur 3 ; la 3e reste seule, d'identifiant le sien", () => {
    const groups = composeGroups(CATEGORIES, [], { kind: "merge", categoryIds: ["feminine", "mixte"] });
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ categoryIds: ["mixte", "feminine"], finalsMerged: false });
    expect(groups[0].id).not.toBe("mixte");
    expect(groups[1]).toEqual({ id: "u15", categoryIds: ["u15"], finalsMerged: false });
  });

  it("regrouper moins de deux catégories (ou une composition existante) ne change rien", () => {
    expect(composeGroups(CATEGORIES, [], { kind: "merge", categoryIds: ["mixte"] })).toEqual(allGroups(CATEGORIES, []));
    expect(composeGroups(CATEGORIES, [MERGED], { kind: "merge", categoryIds: ["mixte", "feminine"] })).toEqual(
      allGroups(CATEGORIES, [MERGED]),
    );
  });

  it("regrouper une catégorie d'un groupe fusionné : elle le quitte, la catégorie restée seule redevient un groupe seul", () => {
    const groups = composeGroups(CATEGORIES, [MERGED], { kind: "merge", categoryIds: ["feminine", "u15"] });
    expect(groups).toEqual([
      { id: "mixte", categoryIds: ["mixte"], finalsMerged: false },
      expect.objectContaining({ categoryIds: ["feminine", "u15"], finalsMerged: false }),
    ]);
  });

  it("scinder rend des groupes seuls d'identifiant celui de chaque catégorie", () => {
    expect(composeGroups(CATEGORIES, [{ ...MERGED, finalsMerged: true }], { kind: "split", groupId: "g-mf" })).toEqual(
      allGroups(CATEGORIES, []),
    );
  });

  it("l'option de fusion ne s'applique qu'à un groupe d'au moins deux catégories", () => {
    const merged = composeGroups(CATEGORIES, [MERGED], { kind: "finals", groupId: "g-mf", merged: true });
    expect(merged[0]).toEqual({ id: "g-mf", categoryIds: ["mixte", "feminine"], finalsMerged: true });
    const single = composeGroups(CATEGORIES, [MERGED], { kind: "finals", groupId: "u15", merged: true });
    expect(single[1]).toEqual({ id: "u15", categoryIds: ["u15"], finalsMerged: false });
  });
});

describe("sameComposition", () => {
  it("compare les ensembles de catégories, pas les options ni les identifiants", () => {
    const a = allGroups(CATEGORIES, [MERGED]);
    expect(sameComposition(a, composeGroups(CATEGORIES, [MERGED], { kind: "finals", groupId: "g-mf", merged: true }))).toBe(
      true,
    );
    expect(sameComposition(a, allGroups(CATEGORIES, []))).toBe(false);
  });
});

describe("noms et journées par groupe", () => {
  it("groupNames : catégories par leur libellé, groupe fusionné par « Mixte + Féminine »", () => {
    const names = groupNames(CATEGORIES, [MERGED]);
    expect(names.get("g-mf")).toBe("Mixte + Féminine");
    expect(names.get("u15")).toBe("U15");
    expect(names.get("feminine")).toBe("Féminine");
  });

  it("dayCategoriesLabel présente les catégories d'une journée par groupe", () => {
    expect(dayCategoriesLabel(["feminine", "mixte", "u15"], CATEGORIES, [MERGED])).toBe("Mixte + Féminine, U15");
    expect(dayCategoriesLabel(["u15"], CATEGORIES, [])).toBe("U15");
  });

  it("expandGroupDays : la journée d'un groupe reçoit toutes ses catégories", () => {
    const day = (dayIndex: number, categoryIds: string[] | null): ScheduleDay => ({
      dayIndex,
      date: "2026-06-20",
      startTime: "09:00",
      targetEndTime: null,
      roundCount: 4,
      categoryIds,
    });
    expect(expandGroupDays([day(1, ["g-mf"]), day(2, ["u15"]), day(3, null)], CATEGORIES, [MERGED])).toEqual([
      day(1, ["mixte", "feminine"]),
      day(2, ["u15"]),
      day(3, null),
    ]);
  });

  it("categoryBadgeClass : couleur stable par rang, cyclique", () => {
    expect(categoryBadgeClass(0)).toBe(categoryBadgeClass(8));
    expect(categoryBadgeClass(0)).not.toBe(categoryBadgeClass(1));
  });
});

import { describe, expect, it } from "vitest";
import baseline from "../fixtures/schedule-groups-baseline.json";
import { capacityNotice } from "@/domain/schedule/capacity";
import { detectConflicts } from "@/domain/schedule/conflicts";
import { groupLabel, groupOf, unitOf, type PlayGroup } from "@/domain/schedule/groups";
import { rosterChanges } from "@/domain/schedule/rest";
import { buildSnapshot, type SnapshotContext } from "@/domain/schedule/snapshot";
import type { PlannedMatch, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { generateSchedule } from "@/lib/schedule/generate";
import { publishedScheduleSchema } from "@/lib/schedule/published";

const MERGED: PlayGroup = { id: "g-mf", categoryIds: ["mixte", "feminine"], finalsMerged: false };
const CATEGORIES = [
  { id: "feminine", label: "Féminine", sortOrder: 1 },
  { id: "mixte", label: "Mixte", sortOrder: 0 },
];

/** 10 équipes Mixte et 2 Féminine ; `groups` donne leur groupe (vide : chaque catégorie seule). */
function teams(groups: PlayGroup[] = [], mixte = 10, feminine = 2): TeamRef[] {
  const make = (prefix: string, categoryId: string, count: number, from: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${prefix}${i + 1}`,
      number: from + i,
      name: `${categoryId === "mixte" ? "Mixte" : "Féminine"} ${i + 1}`,
      categoryId,
      groupId: groupOf(groups, categoryId),
      status: "confirmed",
    }));
  return [...make("m", "mixte", mixte, 1), ...make("f", "feminine", feminine, mixte + 1)];
}

const workshop = (i: number, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: "",
  ruleType: "ranking",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});

const WORKSHOPS = [1, 2, 3, 4, 5]
  .map((i) => workshop(i))
  .concat(
    workshop(0, { id: "r-duels", label: "Duels", inRotation: false, isRupture: true, ruptureFormat: "duels", durationMinutes: 20 }),
  );

/** Même entrée que tests/fixtures/schedule-groups-baseline.json (génération d'avant les groupes). */
function draft(over: Partial<ScheduleDraft> = {}): ScheduleDraft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 7 },
    roundMinutes: 12,
    days: [{ dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 6, categoryIds: null }],
    breaks: [
      { dayIndex: 1, afterRound: 3, kind: "rupture", label: "Duels", minutes: 20, sortOrder: 0, workshopId: "r-duels", ruptureFormat: "duels" },
    ],
    matches: [],
    ...over,
  };
}

const generate = (groups: PlayGroup[]) =>
  generateSchedule({ draft: draft(), teams: teams(groups), workshops: WORKSHOPS, effort: 0.25, timeBudgetMs: 60_000 });

describe("groupOf, unitOf, groupLabel", () => {
  it("groupOf : identifiant du groupe fusionné, ou la catégorie elle-même hors de tout groupe", () => {
    expect(groupOf([MERGED], "feminine")).toBe("g-mf");
    expect(groupOf([MERGED], "mixte")).toBe("g-mf");
    expect(groupOf([MERGED], "u13")).toBe("u13");
    expect(groupOf([], "mixte")).toBe("mixte");
  });

  it("unitOf : le groupe s'il est fusionné jusqu'à la fin, sinon la catégorie", () => {
    expect(unitOf([{ ...MERGED, finalsMerged: true }], "feminine")).toBe("g-mf");
    expect(unitOf([MERGED], "feminine")).toBe("feminine");
    expect(unitOf([{ id: "solo", categoryIds: ["solo"], finalsMerged: true }], "solo")).toBe("solo");
    expect(unitOf([], "mixte")).toBe("mixte");
  });

  it("groupLabel : libellés joints par « + » dans l'ordre des catégories", () => {
    expect(groupLabel(MERGED, CATEGORIES)).toBe("Mixte + Féminine");
    expect(groupLabel({ id: "mixte", categoryIds: ["mixte"], finalsMerged: false }, CATEGORIES)).toBe("Mixte");
  });
});

describe("generateSchedule par groupe", () => {
  it("groupe fusionné : rencontres du groupe, Mixte et Féminine mêlées, repos équilibrés", () => {
    const result = generate([MERGED]);
    expect(result.quality.hardViolations).toEqual([]);
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.every((m) => m.groupId === "g-mf")).toBe(true);
    const categoryOf = new Map(teams([MERGED]).map((t) => [t.id, t.categoryId]));
    const mixed = (m: PlannedMatch) => new Set(m.teams.map((t) => categoryOf.get(t.teamId))).size > 1;
    expect(result.matches.some((m) => m.phase === "rotation" && mixed(m))).toBe(true);

    const rotation = result.matches.filter((m) => m.phase === "rotation");
    const rests = new Map(teams().map((t) => [t.id, 0]));
    for (let round = 1; round <= 6; round++) {
      const playing = new Set(rotation.filter((m) => m.round === round).flatMap((m) => m.teams.map((t) => t.teamId)));
      for (const id of rests.keys()) if (!playing.has(id)) rests.set(id, rests.get(id)! + 1);
    }
    const least = Math.min(...rests.values());
    expect(rests.get("f1")! - least).toBeLessThanOrEqual(1);
    expect(rests.get("f2")! - least).toBeLessThanOrEqual(1);
  });

  it("sans groupe : résultat identique à la génération d'avant les groupes (groupId = categoryId)", () => {
    const { matches, ...rest } = baseline as unknown as {
      matches: (Omit<PlannedMatch, "groupId"> & { categoryId: string })[];
    } & Record<string, unknown>;
    const expected = {
      ...rest,
      matches: matches.map(({ categoryId, ...m }) => ({ ...m, groupId: categoryId })),
    };
    expect(generate([])).toStrictEqual(expected);
  });
});

describe("capacité et équipe seule, par groupe", () => {
  const rounds = [{ round: 1, categoryIds: null }];
  const capacity = (groups: PlayGroup[]) =>
    capacityNotice({ rounds, teams: teams(groups, 3, 1), workshops: [workshop(1), workshop(2)], oddTeamMode: "bye" });

  it("une équipe Féminine fusionnée avec Mixte n'est pas laissée de côté", () => {
    // Seule dans sa catégorie : Mixte (3) joue une rencontre, une équipe au repos.
    expect(capacity([]).restingPerRound).toBe(1);
    // Fusionnée : 4 équipes, deux rencontres, personne au repos.
    expect(capacity([MERGED]).restingPerRound).toBe(0);
  });

  it("rosterChanges ne la signale pas seule", () => {
    const saved = draft({ breaks: [] });
    expect(rosterChanges(saved, teams([], 3, 1), []).alone.map((t) => t.id)).toEqual(["f1"]);
    expect(rosterChanges(saved, teams([MERGED], 3, 1), []).alone).toEqual([]);
  });

  it("groupe qualifié (Féminine qualifiée) : une équipe Mixte ajoutée ne change rien, le groupe est signalé", () => {
    const saved = draft({ breaks: [] });
    const roster = teams([MERGED], 3, 2);
    const added = { ...roster[0], id: "m9", number: 99 };
    const changes = rosterChanges(saved, [...roster, added], [MERGED.id]);
    expect(changes.added).toEqual([]);
    expect(changes.qualifiedTouched).toEqual([MERGED.id]);
  });
});

describe("detectConflicts par groupe", () => {
  const match = (groupId: string, ...ids: string[]): PlannedMatch => ({
    phase: "rotation",
    round: 1,
    workshopId: "w1",
    groupId,
    teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })),
  });
  const ctx = (groups: PlayGroup[]) => ({
    teams: teams(groups, 2, 2),
    workshops: [workshop(1)],
    categories: CATEGORIES,
    groups,
  });
  const codes = (d: ScheduleDraft, groups: PlayGroup[]) =>
    detectConflicts(d, ctx(groups))
      .filter((c) => c.level === "blocking")
      .map((c) => c.code);
  const oneRound = (matches: PlannedMatch[], categoryIds: string[] | null = null) =>
    draft({ breaks: [], matches, days: [{ ...draft().days[0], roundCount: 1, categoryIds }] });

  it("une rencontre Mixte + Féminine du groupe fusionné est admise", () => {
    expect(codes(oneRound([match("g-mf", "m1", "f1")]), [MERGED])).toEqual([]);
  });

  it("une équipe hors du groupe de la rencontre est un mélange", () => {
    expect(codes(oneRound([match("mixte", "m1", "f1")]), [])).toContain("CATEGORY_MIX");
  });

  it("une journée qui contient une partie seulement d'un groupe est refusée", () => {
    expect(codes(oneRound([match("g-mf", "m1", "f1")], ["mixte"]), [MERGED])).toContain("GROUP_SPLIT_DAY");
    expect(codes(oneRound([match("g-mf", "m1", "f1")], ["mixte", "feminine"]), [MERGED])).toEqual([]);
  });
});

describe("buildSnapshot par groupe", () => {
  const ctx = (groups: PlayGroup[]): SnapshotContext => ({
    tournament: { id: "t", name: "T", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-20" },
    teams: teams(groups, 2, 2),
    workshops: [workshop(1)],
    categories: CATEGORIES,
    groups,
    generatedAt: "2026-06-01T10:00:00.000Z",
  });
  const one = (groupId: string, ids: string[]): ScheduleDraft =>
    draft({
      breaks: [],
      days: [{ ...draft().days[0], roundCount: 1 }],
      matches: [{ phase: "rotation", round: 1, workshopId: "w1", groupId, teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })) }],
    });

  it("groupe fusionné : groupId et groupLabel, sans categoryId", () => {
    const snap = buildSnapshot(one("g-mf", ["m1", "f1"]), ctx([MERGED]));
    expect(snap.matches[0].groupId).toBe("g-mf");
    expect(snap.matches[0].groupLabel).toBe("Mixte + Féminine");
    expect(snap.matches[0]).not.toHaveProperty("categoryId");
    expect(snap.matches[0]).not.toHaveProperty("categoryLabel");
    expect(snap.categories).toEqual([
      { id: "feminine", label: "Féminine", groupId: "g-mf" },
      { id: "mixte", label: "Mixte", groupId: "g-mf" },
    ]);
  });

  it("sans fusion : categoryId présent et égal à groupId", () => {
    const snap = buildSnapshot(one("mixte", ["m1", "m2"]), ctx([]));
    expect(snap.matches[0]).toMatchObject({ groupId: "mixte", groupLabel: "Mixte", categoryId: "mixte", categoryLabel: "Mixte" });
    expect(snap.categories).toEqual([{ id: "mixte", label: "Mixte", groupId: "mixte" }]);
  });
});

describe("lecture d'un instantané publié", () => {
  const snapshot = (match: Record<string, unknown>, category: Record<string, unknown>) => ({
    version: 1,
    publishedAt: "2026-06-01T10:00:00+00:00",
    snapshot: {
      days: [{ dayIndex: 1, date: "2026-06-20", categoryIds: null }],
      timeline: [],
      matches: [{ phase: "rotation", round: 1, breakIndex: null, workshopId: "w1", workshopLabel: "A", locationLabel: "", teams: [], ...match }],
      workshops: [],
      teams: [],
      categories: [{ id: "mixte", label: "Mixte", ...category }],
      breaks: [],
    },
  });

  it("ancien instantané (sans groupId) : groupe = catégorie", () => {
    const parsed = publishedScheduleSchema.parse(snapshot({ categoryId: "mixte", categoryLabel: "Mixte" }, {}));
    expect(parsed.snapshot.matches[0]).toMatchObject({ groupId: "mixte", groupLabel: "Mixte", categoryId: "mixte" });
    expect(parsed.snapshot.categories[0].groupId).toBe("mixte");
  });

  it("instantané d'un groupe fusionné (sans categoryId)", () => {
    const parsed = publishedScheduleSchema.parse(
      snapshot({ groupId: "g-mf", groupLabel: "Mixte + Féminine" }, { groupId: "g-mf" }),
    );
    expect(parsed.snapshot.matches[0]).toMatchObject({ groupId: "g-mf", groupLabel: "Mixte + Féminine" });
    expect(parsed.snapshot.categories[0].groupId).toBe("g-mf");
  });

  it("rencontre sans groupe ni catégorie : refusée", () => {
    expect(publishedScheduleSchema.safeParse(snapshot({}, {})).success).toBe(false);
  });
});

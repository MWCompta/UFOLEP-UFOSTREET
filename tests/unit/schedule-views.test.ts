import { describe, expect, it } from "vitest";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import {
  globalGrid,
  nextStepIndex,
  teamItinerary,
  versionLabel,
  workshopSheet,
  workshopsWithSheet,
} from "@/lib/schedule/views";

const team = (n: number, categoryId: string): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status: "confirmed",
});
const workshop = (id: string, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id,
  label: `Atelier ${id}`,
  locationLabel: `Terrain ${id}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});
const pt = (n: number, position: number, plannedAt?: string) => ({
  teamId: `t${n}`,
  position,
  ...(plannedAt ? { plannedAt } : {}),
});

const draft: ScheduleDraft = {
  settings: { scenario: "split_two_days", oddTeamMode: "trio", seed: 1 },
  roundMinutes: 10,
  days: [
    { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null },
    { dayIndex: 2, date: "2026-06-21", startTime: "09:00", targetEndTime: null, roundCount: 1, categoryIds: null },
  ],
  breaks: [
    {
      dayIndex: 1,
      afterRound: 1,
      kind: "rupture",
      label: "Duels",
      minutes: 20,
      workshopId: "wr",
      ruptureFormat: "duels",
      sortOrder: 0,
    },
    {
      dayIndex: 2,
      afterRound: 2,
      kind: "rupture",
      label: "Talent",
      minutes: 20,
      workshopId: "wr",
      ruptureFormat: "passages",
      sortOrder: 0,
    },
  ],
  matches: [
    { phase: "rotation", round: 1, workshopId: "w1", groupId: "cA", teams: [pt(1, 1), pt(2, 2), pt(3, 3)] },
    { phase: "rotation", round: 1, workshopId: "w2", groupId: "cB", teams: [pt(4, 1), pt(5, 2)] },
    { phase: "rotation", round: 2, workshopId: "w3", groupId: "cA", teams: [pt(1, 1), pt(2, 2), pt(3, 3)] },
    { phase: "rotation", round: 2, workshopId: "w2", groupId: "cB", teams: [pt(5, 1), pt(6, 2)] },
    { phase: "rotation", round: 3, workshopId: "w1", groupId: "cB", teams: [pt(4, 1), pt(6, 2)] },
    { phase: "rupture", breakIndex: 0, workshopId: "wr", groupId: "cA", teams: [pt(1, 1), pt(4, 2)] },
    { phase: "rupture", breakIndex: 0, workshopId: "wr", groupId: "cB", teams: [pt(5, 1), pt(6, 2)] },
    {
      phase: "rupture",
      breakIndex: 1,
      workshopId: "wr",
      groupId: "cA",
      teams: [
        pt(1, 1, "2026-06-21T09:00:00+02:00"),
        pt(2, 2, "2026-06-21T09:07:00+02:00"),
        pt(3, 3, "2026-06-21T09:14:00+02:00"),
      ],
    },
  ],
};

const published = publishedScheduleSchema.parse({
  version: 3,
  publishedAt: "2026-06-14T07:05:00Z",
  snapshot: buildSnapshot(draft, {
    tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
    teams: [team(1, "cA"), team(2, "cA"), team(3, "cA"), team(4, "cB"), team(5, "cB"), team(6, "cB")],
    workshops: [workshop("w1"), workshop("w2"), workshop("w3"), workshop("wr", { inRotation: false, isRupture: true })],
    categories: [
      { id: "cA", label: "11-14 ans" },
      { id: "cB", label: "15-17 ans" },
    ],
    groups: [],
    generatedAt: "2026-06-14T07:00:00.000Z",
  }),
});
const s = published.snapshot;

describe("teamItinerary", () => {
  it("renvoie null pour une équipe inconnue", () => {
    expect(teamItinerary(s, 99)).toBeNull();
  });

  it("donne repos, trio, duel et passage dans l'ordre du déroulé", () => {
    const it4 = teamItinerary(s, 4)!;
    expect(it4.team).toEqual({ number: 4, name: "Équipe 4", categoryLabel: "15-17 ans" });
    expect(it4.steps.map((x) => x.status)).toEqual(["match", "match", "rest", "rest", "match"]);
    expect(it4.steps[0].opponents).toEqual(["n° 5 Équipe 5"]);
    expect(it4.steps[0].workshopLabel).toBe("Atelier w2");
    expect(it4.steps[1]).toMatchObject({ format: "duels", opponents: ["n° 1 Équipe 1"], locationLabel: "Terrain wr" });
    expect(it4.steps[2].slot.title).toBe("Tour 2");

    const it1 = teamItinerary(s, 1)!;
    expect(it1.steps[0].opponents).toEqual(["n° 2 Équipe 2", "n° 3 Équipe 3"]);
  });

  it("passages : ordre et heure prévue", () => {
    const step = teamItinerary(s, 2)!.steps.find((x) => x.format === "passages")!;
    expect(step.passage).toEqual({ order: 2, at: "2026-06-21T09:07:00+02:00" });
    expect(step.opponents).toEqual([]);
  });

  it("together : aucun adversaire", () => {
    const together = buildSnapshot(
      {
        ...draft,
        breaks: [{ ...draft.breaks[0], ruptureFormat: "together" }],
        matches: draft.matches.filter((m) => m.phase === "rotation"),
      },
      {
        tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
        teams: [team(1, "cA"), team(2, "cA"), team(3, "cA"), team(4, "cB"), team(5, "cB"), team(6, "cB")],
        workshops: [workshop("w1"), workshop("w2"), workshop("w3"), workshop("wr")],
        categories: [
          { id: "cA", label: "A" },
          { id: "cB", label: "B" },
        ],
        groups: [],
        generatedAt: "2026-06-14T07:00:00.000Z",
      },
    );
    const parsed = publishedScheduleSchema.parse({
      version: 1,
      publishedAt: "2026-06-14T07:05:00Z",
      snapshot: together,
    });
    const step = teamItinerary(parsed.snapshot, 1)!.steps[1];
    expect(step).toMatchObject({ status: "match", format: "together", opponents: [], workshopId: "wr" });
  });
});

describe("globalGrid", () => {
  it("ne contient aucune équipe de l'autre catégorie", () => {
    const grid = globalGrid(s, "cA");
    const text = JSON.stringify(grid);
    expect(text).not.toContain("Équipe 4");
    expect(text).toContain("n° 1 Équipe 1");
    expect(grid.days[0].workshops.map((w) => w.id)).toEqual(["w1", "w3"]);
  });

  it("colonnes = ateliers du jour, pauses sans cellules", () => {
    const grid = globalGrid(s, null);
    expect(grid.days.map((d) => d.workshops.map((w) => w.id))).toEqual([["w1", "w2", "w3"], ["w1"]]);
    const [r1, brk] = grid.days[0].rows;
    // Sans fusion : ni nom de groupe ni badge de catégorie.
    expect(r1.cells.w1).toEqual([
      {
        groupLabel: null,
        teams: ["n° 1 Équipe 1", "n° 2 Équipe 2", "n° 3 Équipe 3"].map((label) => ({ label, category: null })),
      },
    ]);
    expect(brk.slot.kind).toBe("break");
    expect(brk.cells).toEqual({});
  });
});

describe("groupe fusionné (Mixte + Féminine)", () => {
  // cA = Mixte, cB = Féminine regroupées (g-mf) ; cC = U15 seule.
  const groups = [{ id: "g-mf", categoryIds: ["cA", "cB"], finalsMerged: false }];
  const mergedTeam = (n: number, categoryId: string): TeamRef => ({
    ...team(n, categoryId),
    groupId: categoryId === "cC" ? "cC" : "g-mf",
  });
  const merged = publishedScheduleSchema.parse({
    version: 1,
    publishedAt: "2026-06-14T07:05:00Z",
    snapshot: buildSnapshot(
      {
        ...draft,
        days: [draft.days[0]],
        breaks: [],
        matches: [
          { phase: "rotation", round: 1, workshopId: "w1", groupId: "g-mf", teams: [pt(1, 1), pt(4, 2)] },
          { phase: "rotation", round: 1, workshopId: "w2", groupId: "cC", teams: [pt(7, 1), pt(8, 2)] },
        ],
      },
      {
        tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
        teams: [mergedTeam(1, "cA"), mergedTeam(4, "cB"), mergedTeam(7, "cC"), mergedTeam(8, "cC")],
        workshops: [workshop("w1"), workshop("w2")],
        categories: [
          { id: "cA", label: "Mixte" },
          { id: "cB", label: "Féminine" },
          { id: "cC", label: "U15" },
        ],
        groups,
        generatedAt: "2026-06-14T07:00:00.000Z",
      },
    ),
  }).snapshot;

  it("grille : nom du groupe et badge de catégorie sur la rencontre du groupe, rien sur la catégorie seule", () => {
    const [r1] = globalGrid(merged, null).days[0].rows;
    expect(r1.cells.w1).toEqual([
      {
        groupLabel: "Mixte + Féminine",
        teams: [
          { label: "n° 1 Équipe 1", category: { label: "Mixte", colorIndex: 0 } },
          { label: "n° 4 Équipe 4", category: { label: "Féminine", colorIndex: 1 } },
        ],
      },
    ]);
    expect(r1.cells.w2[0]).toMatchObject({ groupLabel: null, teams: [{ category: null }, { category: null }] });
  });

  it("filtre par catégorie : la rencontre du groupe apparaît pour chacune de ses catégories", () => {
    for (const categoryId of ["cA", "cB"]) {
      const grid = globalGrid(merged, categoryId);
      expect(grid.days[0].workshops.map((w) => w.id)).toEqual(["w1"]);
    }
    expect(globalGrid(merged, "cC").days[0].workshops.map((w) => w.id)).toEqual(["w2"]);
  });

  it("parcours et fiche d'atelier : nom du groupe, catégorie de chaque équipe", () => {
    const step = teamItinerary(merged, 1)!.steps[0];
    expect(step).toMatchObject({ groupLabel: "Mixte + Féminine", opponents: ["n° 4 Équipe 4 (Féminine)"] });
    expect(teamItinerary(merged, 7)!.steps[0]).toMatchObject({ groupLabel: null, opponents: ["n° 8 Équipe 8"] });
    expect(workshopSheet(merged, "w1")!.steps[0].matches).toEqual([
      { groupLabel: "Mixte + Féminine", teams: ["n° 1 Équipe 1 (Mixte)", "n° 4 Équipe 4 (Féminine)"], plannedAt: [null, null] },
    ]);
  });
});

describe("workshopSheet", () => {
  const togetherSnapshot = () =>
    publishedScheduleSchema.parse({
      version: 1,
      publishedAt: "2026-06-14T07:05:00Z",
      snapshot: buildSnapshot(
        {
          ...draft,
          breaks: [{ ...draft.breaks[0], ruptureFormat: "together" }],
          matches: draft.matches.filter((m) => m.phase === "rotation"),
        },
        {
          tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
          teams: [team(1, "cA"), team(2, "cA"), team(3, "cA"), team(4, "cB"), team(5, "cB"), team(6, "cB")],
          workshops: [workshop("w1"), workshop("w2"), workshop("w3"), workshop("wr"), workshop("wz")],
          categories: [
            { id: "cA", label: "A" },
            { id: "cB", label: "B" },
          ],
          groups: [],
          generatedAt: "2026-06-14T07:00:00.000Z",
        },
      ),
    }).snapshot;

  it("atelier d'une rupture « toutes ensemble » : fiche avec le créneau, sans rencontre", () => {
    const sn = togetherSnapshot();
    const sheet = workshopSheet(sn, "wr")!;
    expect(sheet.workshop.label).toBe("Atelier wr");
    const brk = sheet.steps.find((x) => x.note)!;
    expect(brk).toMatchObject({ note: "Toutes les équipes", matches: [] });
    expect(brk.slot.title).toBe("Rupture : Duels");
    expect(sheet.steps.filter((x) => x.matches.length > 0)).toEqual([]);
    expect(workshopsWithSheet(sn).map((w) => w.id)).toEqual(["w1", "w2", "w3", "wr"]);
  });

  it("renvoie null pour un atelier sans rencontre ni rupture", () => {
    expect(workshopSheet(togetherSnapshot(), "wz")).toBeNull();
  });

  it("une rupture de duels n'ajoute pas de note : les rencontres suffisent", () => {
    expect(workshopSheet(s, "wr")!.steps.every((x) => x.note === null)).toBe(true);
  });

  it("renvoie null pour un atelier inconnu", () => {
    expect(workshopSheet(s, "inconnu")).toBeNull();
  });
  it("intercale les pauses", () => {
    const sheet = workshopSheet(s, "w2")!;
    expect(sheet.workshop.label).toBe("Atelier w2");
    expect(sheet.steps.map((x) => x.slot.kind)).toEqual(["round", "break", "round", "break", "round"]);
    expect(sheet.steps[0].matches).toEqual([
      { groupLabel: null, teams: ["n° 4 Équipe 4", "n° 5 Équipe 5"], plannedAt: [null, null] },
    ]);
    expect(workshopSheet(s, "wr")!.steps[3].matches[0].plannedAt).toHaveLength(3);
  });
});

describe("nextStepIndex", () => {
  const steps = teamItinerary(s, 1)!.steps; // J1 09:00-09:10, 09:10-09:30, 09:30-09:40 ; J2 09:00-09:20, 09:20-09:30
  it("veille du tournoi : premier pas", () => {
    expect(nextStepIndex(steps, new Date("2026-06-19T10:00:00+02:00"))).toBe(0);
  });
  it("entre deux tours : tour suivant", () => {
    expect(nextStepIndex(steps, new Date("2026-06-20T09:35:00+02:00"))).toBe(2);
  });
  it("entre jour 1 et jour 2 : premier pas du jour 2", () => {
    expect(nextStepIndex(steps, new Date("2026-06-20T20:00:00+02:00"))).toBe(3);
  });
  it("après la fin : null", () => {
    expect(nextStepIndex(steps, new Date("2026-06-21T12:00:00+02:00"))).toBeNull();
  });
});

describe("versionLabel", () => {
  it("formate en heure de Paris", () => {
    expect(versionLabel(3, "2026-06-14T07:05:00Z")).toBe("Planning version 3 du 14/06/2026 09:05");
  });
  it("brouillon", () => {
    expect(versionLabel(null, null)).toBe("BROUILLON");
  });
});

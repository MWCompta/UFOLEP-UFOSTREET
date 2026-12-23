import { describe, expect, it } from "vitest";
import type { StandingRow } from "@/domain/ranking/standings";
import {
  nextEvent,
  podiumRows,
  recentScreenResults,
  screenViews,
  type ScreenTimelineEntry,
} from "@/lib/live/screen-views";

const row = (rank: number, i: number): StandingRow => ({
  rank,
  teamId: `t${i}`,
  number: i,
  name: `Équipe ${i}`,
  points: 0,
  bonus: 0,
  played: 0,
  wins: 0,
  draws: 0,
  losses: 0,
  goalDiff: 0,
  goalsFor: 0,
  forfeit: false,
});
const rows = (n: number) => Array.from({ length: n }, (_, i) => row(i + 1, i + 1));

describe("screenViews", () => {
  it("une vue par page de classement de chaque catégorie, puis derniers résultats et prochain évènement", () => {
    const views = screenViews({
      categories: [
        { id: "A", label: "11-14" },
        { id: "B", label: "15-17" },
      ],
      standings: { A: rows(14), B: rows(6) },
      rowsPerPage: 10,
    });
    expect(views).toEqual([
      { kind: "standings", categoryId: "A", page: 1, pages: 2 },
      { kind: "standings", categoryId: "A", page: 2, pages: 2 },
      { kind: "standings", categoryId: "B", page: 1, pages: 1 },
      { kind: "recent" },
      { kind: "next" },
    ]);
  });

  it("catégorie vide (ou absente du classement) ignorée", () => {
    const views = screenViews({
      categories: [
        { id: "A", label: "11-14" },
        { id: "B", label: "15-17" },
        { id: "C", label: "18+" },
      ],
      standings: { A: [], B: rows(10) },
      rowsPerPage: 10,
    });
    expect(views).toEqual([
      { kind: "standings", categoryId: "B", page: 1, pages: 1 },
      { kind: "recent" },
      { kind: "next" },
    ]);
  });

  it("classement pas encore lu : derniers résultats et prochain évènement seulement", () => {
    expect(screenViews({ categories: [{ id: "A", label: "x" }], standings: {}, rowsPerPage: 10 })).toEqual([
      { kind: "recent" },
      { kind: "next" },
    ]);
  });
});

describe("podiumRows", () => {
  it("rang ≤ 3 de chaque catégorie, ex æquo à la 3e place inclus", () => {
    const a = [row(1, 1), row(2, 2), row(3, 3), row(3, 4), row(5, 5)];
    const b = [row(1, 6), row(1, 7)];
    const podium = podiumRows({ A: a, B: b, C: [] });
    expect(podium.A.map((r) => r.teamId)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(podium.A).toHaveLength(4);
    expect(podium.B.map((r) => r.teamId)).toEqual(["t6", "t7"]);
    expect(podium.C).toEqual([]);
  });
});

type R = Parameters<typeof recentScreenResults>[0]["results"][number];
const result = (matchId: string, workshopId: string, round: number, updatedAt: string): R => ({
  matchId,
  phase: "rotation",
  round,
  breakIndex: null,
  workshopId,
  categoryId: "A",
  updatedAt,
  teams: [],
});

describe("recentScreenResults", () => {
  const slotStart = (r: R) => `2026-12-19T0${r.round}:00:00Z`;
  it("plus récents d'abord (créneau puis saisie), ateliers fermés exclus, limités", () => {
    const list = recentScreenResults({
      results: [
        result("m1", "w1", 1, "2026-12-19T09:00:00Z"),
        result("m2", "w2", 2, "2026-12-19T09:10:00Z"),
        result("m3", "w1", 2, "2026-12-19T09:20:00Z"),
        result("m4", "w3", 3, "2026-12-19T09:00:00Z"),
      ],
      closedWorkshopIds: ["w3"],
      slotStart,
      limit: 2,
    });
    expect(list.map((r) => r.matchId)).toEqual(["m3", "m2"]);
  });
});

describe("nextEvent", () => {
  const timeline: ScreenTimelineEntry[] = [
    {
      dayIndex: 0,
      round: 1,
      breakIndex: null,
      label: "Tour 1",
      start: "2026-12-19T09:00:00Z",
      end: "2026-12-19T09:15:00Z",
    },
    {
      dayIndex: 0,
      round: 2,
      breakIndex: null,
      label: "Tour 2",
      start: "2026-12-19T09:15:00Z",
      end: "2026-12-19T09:30:00Z",
    },
    {
      dayIndex: 0,
      round: null,
      breakIndex: 0,
      label: "Repas",
      start: "2026-12-19T09:30:00Z",
      end: "2026-12-19T10:30:00Z",
    },
  ];
  const r1 = { dayIndex: 0, kind: "round" as const, round: 1, breakIndex: null };
  const r2 = { dayIndex: 0, kind: "round" as const, round: 2, breakIndex: null };

  it("avant tout lancement : le premier créneau, à l'heure prévue", () => {
    const next = nextEvent({ timeline, delays: [], launched: [], now: new Date("2026-12-19T08:00:00Z") });
    expect(next).toEqual({
      label: "Tour 1",
      dayIndex: 0,
      start: "2026-12-19T09:00:00Z",
      plannedStart: "2026-12-19T09:00:00Z",
    });
  });

  it("premier créneau non lancé dont la fin (décalée) n'est pas passée, heure décalée du retard", () => {
    const next = nextEvent({
      timeline,
      delays: [{ dayIndex: 0, seconds: 600, fromStart: "2026-12-19T09:15:00Z" }],
      launched: [r1],
      now: new Date("2026-12-19T09:12:00Z"),
    });
    expect(next?.label).toBe("Tour 2");
    expect(Date.parse(next!.start)).toBe(Date.parse("2026-12-19T09:25:00Z"));
    expect(next?.plannedStart).toBe("2026-12-19T09:15:00Z");
  });

  it("créneau sauté et déjà fini : ignoré ; plus rien : null", () => {
    expect(nextEvent({ timeline, delays: [], launched: [r2], now: new Date("2026-12-19T09:20:00Z") })?.label).toBe(
      "Repas",
    );
    expect(nextEvent({ timeline, delays: [], launched: [], now: new Date("2026-12-19T11:00:00Z") })).toBeNull();
  });
});

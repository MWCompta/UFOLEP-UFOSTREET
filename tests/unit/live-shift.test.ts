import type { PublishedSchedule } from "@/lib/schedule/published";
import { describe, expect, it } from "vitest";
import { editDeadline } from "@/domain/ranking/deadlines";
import { shiftInstant, shiftSnapshot, type DayDelay } from "@/domain/live/shift";
import { snapshot } from "../fixtures/ranking-snapshot";

const delay = (over: Partial<DayDelay> = {}): DayDelay => ({
  dayIndex: 0,
  seconds: 720,
  fromStart: "2027-03-08T09:30:00+01:00",
  ...over,
});

describe("shiftInstant", () => {
  it("décale un instant du jour après fromStart en gardant le décalage horaire", () => {
    expect(shiftInstant("2027-03-08T10:00:00+01:00", 0, [delay()])).toBe("2027-03-08T10:12:00+01:00");
  });
  it("laisse un instant antérieur à fromStart, ou d'un autre jour", () => {
    expect(shiftInstant("2027-03-08T09:29:59+01:00", 0, [delay()])).toBe("2027-03-08T09:29:59+01:00");
    expect(shiftInstant("2027-03-08T10:00:00+01:00", 1, [delay()])).toBe("2027-03-08T10:00:00+01:00");
  });
  it("inclut fromStart lui-même", () => {
    expect(shiftInstant("2027-03-08T09:30:00+01:00", 0, [delay()])).toBe("2027-03-08T09:42:00+01:00");
  });
  it("accepte un retard négatif", () => {
    expect(shiftInstant("2027-03-08T10:00:00+01:00", 0, [delay({ seconds: -300 })])).toBe("2027-03-08T09:55:00+01:00");
  });
  it("cumule plusieurs retards du jour", () => {
    const ds = [delay(), delay({ seconds: 60, fromStart: "2027-03-08T10:00:00+01:00" })];
    expect(shiftInstant("2027-03-08T10:00:00+01:00", 0, ds)).toBe("2027-03-08T10:13:00+01:00");
    expect(shiftInstant("2027-03-08T09:45:00+01:00", 0, ds)).toBe("2027-03-08T09:57:00+01:00");
  });
  it("sans retard, renvoie l'instant tel quel", () => {
    expect(shiftInstant("2027-03-08T10:00:00+01:00", 0, [])).toBe("2027-03-08T10:00:00+01:00");
  });
});

// Fixture : jour 1 T1 09:00, T2 09:10, T3 09:20, rupture 09:30-09:50 ; jour 2 T4 09:00, T5 09:10.
describe("shiftSnapshot", () => {
  const d: DayDelay[] = [{ dayIndex: 1, seconds: 300, fromStart: "2026-06-20T09:10:00+02:00" }];
  const s = shiftSnapshot(snapshot, d);

  it("décale rounds, timeline, breaks et plannedAt du jour après fromStart", () => {
    expect(s.rounds.map((r) => [r.round, r.start, r.end])).toEqual([
      [1, "2026-06-20T09:00:00+02:00", "2026-06-20T09:10:00+02:00"],
      [2, "2026-06-20T09:15:00+02:00", "2026-06-20T09:25:00+02:00"],
      [3, "2026-06-20T09:25:00+02:00", "2026-06-20T09:35:00+02:00"],
      [4, "2026-06-21T09:00:00+02:00", "2026-06-21T09:10:00+02:00"],
      [5, "2026-06-21T09:10:00+02:00", "2026-06-21T09:20:00+02:00"],
    ]);
    const rupture = s.timeline.find((e) => e.breakIndex === 0)!;
    expect([rupture.start, rupture.end]).toEqual(["2026-06-20T09:35:00+02:00", "2026-06-20T09:55:00+02:00"]);
    expect([s.breaks[0].start, s.breaks[0].end]).toEqual(["2026-06-20T09:35:00+02:00", "2026-06-20T09:55:00+02:00"]);
    const m = s.matches.find((x) => x.phase === "rotation" && x.round === 2)!;
    expect(m.start).toBe("2026-06-20T09:15:00+02:00");
  });
  it("laisse le jour 2 et ne modifie pas l'original", () => {
    expect(s.timeline.filter((e) => e.dayIndex === 2)).toEqual(snapshot.timeline.filter((e) => e.dayIndex === 2));
    expect(snapshot.rounds[1].start).toBe("2026-06-20T09:10:00+02:00");
  });
  it("décale plannedAt d'un match", () => {
    const base = {
      ...snapshot,
      matches: snapshot.matches.map((m) =>
        m.phase === "rotation" && m.round === 3
          ? { ...m, teams: m.teams.map((t) => ({ ...t, plannedAt: "2026-06-20T09:20:00+02:00" })) }
          : m,
      ),
    };
    const out = shiftSnapshot(base, d);
    const m3 = out.matches.find((m) => m.phase === "rotation" && m.round === 3)!;
    expect(m3.teams.every((t) => t.plannedAt === "2026-06-20T09:25:00+02:00")).toBe(true);
    const m1 = out.matches.find((m) => m.phase === "rotation" && m.round === 1)!;
    expect(m1.teams.every((t) => t.plannedAt === null)).toBe(true);
  });
  it("retard vide : même contenu", () => {
    expect(shiftSnapshot(snapshot, [])).toEqual(snapshot);
  });
  it("le délai de correction du tour précédent suit le début décalé du suivant", () => {
    const m = { phase: "rotation" as const, round: 1, breakIndex: null, dayIndex: 1 };
    expect(editDeadline(snapshot, m)).toBe("2026-06-20T09:10:00+02:00");
    expect(editDeadline(s, m)).toBe("2026-06-20T09:15:00+02:00");
    // Dernier tour du jour : fin décalée + 15 min.
    expect(editDeadline(s, { ...m, round: 3 })).toBe("2026-06-20T09:50:00+02:00");
  });
  it("accepte la forme zod : rupture sans horaires, rounds facultatif", () => {
    const zodLike = {
      timeline: snapshot.timeline,
      matches: snapshot.matches.map(({ phase, round, breakIndex, teams }) => ({ phase, round, breakIndex, teams })),
      breaks: [{ breakIndex: 0 }],
    };
    const out = shiftSnapshot(zodLike, d);
    expect(out.timeline[1].start).toBe("2026-06-20T09:15:00+02:00");
    expect(out.breaks).toEqual([{ breakIndex: 0 }]);
    expect(out).not.toHaveProperty("rounds");
  });
});

// Contrôle de compilation : l'instantané zod des pages publiques est décalable tel quel.
export const _zodSnapshotIsShiftable = (s: PublishedSchedule["snapshot"]): PublishedSchedule["snapshot"] =>
  shiftSnapshot(s, []);

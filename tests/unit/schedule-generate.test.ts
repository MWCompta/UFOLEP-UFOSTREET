import { describe, expect, it } from "vitest";
import { generateSchedule } from "@/lib/schedule/generate";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";

const team = (n: number, status = "confirmed", categoryId = "c1"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status,
});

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

const rupture = (id: string, format: WorkshopRef["ruptureFormat"]): WorkshopRef =>
  workshop(0, { id, label: id, inRotation: false, isRupture: true, ruptureFormat: format, durationMinutes: 20 });

function draft(over: Partial<ScheduleDraft> = {}): ScheduleDraft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 3 },
    roundMinutes: 12,
    days: [
      { dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 3, categoryIds: null },
    ],
    breaks: [],
    matches: [],
    ...over,
  };
}

describe("generateSchedule", () => {
  const teams = [1, 2, 3, 4, 5, 6].map((n) => team(n));
  const workshops = [workshop(1), workshop(2), workshop(3), rupture("r-duels", "duels"), rupture("r-pass", "passages")];

  it("génère la rotation puis les ruptures, avec rapport de qualité et capacité", () => {
    const d = draft({
      breaks: [
        { dayIndex: 1, afterRound: 2, kind: "rupture", label: "Duels", minutes: 15, sortOrder: 0, workshopId: "r-duels", ruptureFormat: "duels" },
        { dayIndex: 1, afterRound: 3, kind: "rupture", label: "Talent", minutes: 30, sortOrder: 1, workshopId: "r-pass", ruptureFormat: "passages" },
      ],
    });
    const result = generateSchedule({ draft: d, teams, workshops });
    const rotation = result.matches.filter((m) => m.phase === "rotation");
    const ruptures = result.matches.filter((m) => m.phase === "rupture");
    expect(rotation).toHaveLength(9);
    expect(result.quality.hardViolations).toEqual([]);
    expect(result.quality.repeatedPairs).toBe(0);
    expect(result.capacity.restingPerRound).toBe(0);
    expect(result.truncated).toBe(false);
    // 6 équipes, 3 ateliers, 3 tours : aucun adversaire répété possible, minorant 0 atteint.
    expect(result.reachedLowerBound).toBe(true);
    // Duels : 3 paires ; passages : une rencontre, horaires à partir du début du bloc (13:30 + 3 × 12 + 15).
    expect(ruptures.filter((m) => m.breakIndex === 0)).toHaveLength(3);
    const passages = ruptures.find((m) => m.breakIndex === 1)!;
    expect(passages.teams).toHaveLength(6);
    expect(passages.teams.map((t) => t.plannedAt).sort()[0]).toBe("2026-06-20T14:21:00+02:00");
    expect(result.ruptureOverruns).toEqual([]);
  });

  it("même graine, même planning", () => {
    const a = generateSchedule({ draft: draft(), teams, workshops });
    const b = generateSchedule({ draft: draft(), teams, workshops });
    expect(a.matches).toEqual(b.matches);
  });

  it("sans tour de rotation : aucune rencontre de rotation, pas d'erreur", () => {
    const d = draft({ days: [{ ...draft().days[0], roundCount: 0 }] });
    const result = generateSchedule({ draft: d, teams, workshops });
    expect(result.matches).toEqual([]);
    expect(result.reachedLowerBound).toBe(false);
  });

  it("refuse de générer sans atelier en rotation", () => {
    expect(() => generateSchedule({ draft: draft(), teams, workshops: [rupture("r", "duels")] })).toThrow(
      "NO_ROTATION_WORKSHOP",
    );
  });
});


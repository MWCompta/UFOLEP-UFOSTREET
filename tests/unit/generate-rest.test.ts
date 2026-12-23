import { describe, expect, it } from "vitest";
import { generateSchedule, generateScheduleRest } from "@/lib/schedule/generate";
import type { PlannedMatch, ScheduleBreak, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";

const team = (n: number, status = "confirmed"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId: "c1",
  groupId: "c1",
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

const block = (afterRound: number, workshopId: string, format: WorkshopRef["ruptureFormat"]): ScheduleBreak => ({
  dayIndex: 1,
  afterRound,
  kind: "rupture",
  label: workshopId,
  minutes: 20,
  sortOrder: afterRound,
  workshopId,
  ruptureFormat: format,
});

const workshops = [
  workshop(1),
  workshop(2),
  workshop(3),
  workshop(4),
  rupture("r-early", "together"),
  rupture("r-free", "free"),
  rupture("r-late", "together"),
];

// Bloc 0 (après le tour 2) : lancé, figé ; bloc 1 : libre ; bloc 2 (après le tour 4) : à reconstruire.
const base: ScheduleDraft = {
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 3 },
  roundMinutes: 12,
  days: [{ dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 6, categoryIds: null }],
  breaks: [block(2, "r-early", "together"), block(3, "r-free", "free"), block(4, "r-late", "together")],
  matches: [],
};

const before = [1, 2, 3, 4, 5, 6].map((n) => team(n));
const freeMatch: PlannedMatch = {
  phase: "rupture",
  breakIndex: 1,
  workshopId: "r-free",
  groupId: "c1",
  teams: [
    { teamId: "t1", position: 1 },
    { teamId: "t6", position: 2 },
  ],
};
const saved: ScheduleDraft = {
  ...base,
  matches: [...generateSchedule({ draft: base, teams: before, workshops }).matches, freeMatch],
};

// Tours 1 à 3 commencés ; t6 forfait, t7 arrive ; l'atelier w4 ferme.
const after = [...before.slice(0, 5), team(6, "forfeit"), team(7)];
const rest = () =>
  generateScheduleRest({
    draft: saved,
    teams: after,
    workshops,
    fromRound: 4,
    frozenBreakIndexes: [0, 1],
    closedWorkshopIds: ["w4"],
  });

const frozen = (matches: PlannedMatch[]) =>
  matches.filter((m) => (m.phase === "rotation" ? m.round! < 4 : m.breakIndex === 0 || m.breakIndex === 1));
const ids = (m: PlannedMatch) => m.teams.map((t) => t.teamId);

describe("generateScheduleRest", { timeout: 30_000 }, () => {
  it("garde à l'identique les rencontres figées", () => {
    const result = rest();
    expect(frozen(result.matches)).toStrictEqual(frozen(saved.matches));
    const later = result.matches.filter((m) => m.phase === "rotation" && m.round! >= 4);
    expect(later.length).toBeGreaterThan(0);
    expect(result.quality.hardViolations).toEqual([]);
  });

  it("n'utilise aucun atelier fermé à partir du premier tour recalculé", () => {
    const later = rest().matches.filter((m) => m.phase === "rotation" && m.round! >= 4);
    expect(later.some((m) => m.workshopId === "w4")).toBe(false);
    expect(saved.matches.some((m) => m.round! < 4 && m.workshopId === "w4")).toBe(true);
  });

  it("place l'équipe ajoutée et retire l'équipe forfait des tours recalculés", () => {
    const later = rest().matches.filter((m) => m.phase === "rotation" && m.round! >= 4);
    expect(later.some((m) => ids(m).includes("t7"))).toBe(true);
    expect(later.some((m) => ids(m).includes("t6"))).toBe(false);
  });

  it("reconstruit la rupture d'un bloc non figé avec l'équipe ajoutée, sans l'équipe forfait", () => {
    const late = rest().matches.filter((m) => m.phase === "rupture" && m.breakIndex === 2);
    expect(late).toHaveLength(1);
    expect(ids(late[0]).sort()).toEqual(["t1", "t2", "t3", "t4", "t5", "t7"]);
    // Le bloc figé garde t6 et ignore t7.
    const early = rest().matches.filter((m) => m.phase === "rupture" && m.breakIndex === 0);
    expect(ids(early[0]).sort()).toEqual(["t1", "t2", "t3", "t4", "t5", "t6"]);
  });

  it("aucune rupture dans un bloc non figé dont l'atelier a fermé ; un bloc figé garde les siennes", () => {
    const closed = (ids: string[]) =>
      generateScheduleRest({ draft: saved, teams: after, workshops, fromRound: 4, frozenBreakIndexes: [0, 1], closedWorkshopIds: ids });
    expect(closed(["w4", "r-late"]).matches.filter((m) => m.breakIndex === 2)).toEqual([]);
    const early = closed(["w4", "r-early"]).matches.filter((m) => m.phase === "rupture" && m.breakIndex === 0);
    expect(early).toStrictEqual(saved.matches.filter((m) => m.phase === "rupture" && m.breakIndex === 0));
  });

  it("laisse intact un bloc au format libre", () => {
    expect(rest().matches.filter((m) => m.breakIndex === 1)).toStrictEqual([freeMatch]);
  });

  it("même passé, mêmes équipes : même résultat", () => {
    expect(rest()).toStrictEqual(rest());
  });

  it("à partir du tour 1, équivaut à generateSchedule sur la même graine", () => {
    const req = { draft: base, teams: before, workshops };
    expect(generateScheduleRest({ ...req, fromRound: 1, frozenBreakIndexes: [], closedWorkshopIds: [] })).toStrictEqual(
      generateSchedule(req),
    );
  });

  it("lève SCHEDULE_NOTHING_TO_RECALCULATE quand tous les tours ont commencé", () => {
    expect(() =>
      generateScheduleRest({
        draft: saved,
        teams: after,
        workshops,
        fromRound: 7,
        frozenBreakIndexes: [],
        closedWorkshopIds: [],
      }),
    ).toThrow("SCHEDULE_NOTHING_TO_RECALCULATE");
  });
});

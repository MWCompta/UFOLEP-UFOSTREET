import { describe, expect, it } from "vitest";
import type {
  ScheduleBreak,
  ScheduleDraft,
  WorkshopRef,
} from "@/domain/schedule/types";
import {
  computeTimeline,
  dayOverrun,
  defaultRoundMinutes,
} from "@/domain/schedule/timeline";

function brk(
  p: Partial<ScheduleBreak> & Pick<ScheduleBreak, "afterRound" | "minutes">,
): ScheduleBreak {
  return { dayIndex: 1, kind: "pause", label: "Pause", sortOrder: 0, ...p };
}

function draft(over: Partial<ScheduleDraft> = {}): ScheduleDraft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 12,
    days: [
      {
        dayIndex: 1,
        date: "2026-06-20",
        startTime: "13:30",
        targetEndTime: null,
        roundCount: 12,
        categoryIds: null,
      },
    ],
    breaks: [
      brk({
        afterRound: 4,
        minutes: 15,
        kind: "rupture",
        label: "Rupture 1",
        workshopId: "w1",
        ruptureFormat: "together",
      }),
      brk({
        afterRound: 7,
        minutes: 15,
        kind: "rupture",
        label: "Rupture 2",
        workshopId: "w2",
        ruptureFormat: "duels",
      }),
      brk({ afterRound: 10, minutes: 20, kind: "snack", label: "Goûter" }),
    ],
    matches: [],
    ...over,
  };
}

const hhmm = (iso: string) => iso.slice(11, 16);

describe("computeTimeline", () => {
  it("Lunéville : le tour 5 commence à 14:33 et le tour 12 finit à 16:44", () => {
    const t = computeTimeline(draft());
    const r5 = t.find((e) => e.kind === "round" && e.round === 5)!;
    const r12 = t.find((e) => e.kind === "round" && e.round === 12)!;
    expect(hhmm(r5.start)).toBe("14:33");
    expect(hhmm(r12.end)).toBe("16:44");
    expect(t).toHaveLength(15);
  });

  it("donne un ISO Europe/Paris avec le décalage de l'heure d'été", () => {
    const t = computeTimeline(draft());
    expect(t[0].start).toBe("2026-06-20T13:30:00+02:00");
  });

  it("gère l'heure d'hiver", () => {
    const d = draft({
      days: [
        {
          dayIndex: 1,
          date: "2026-12-05",
          startTime: "09:30",
          targetEndTime: null,
          roundCount: 1,
          categoryIds: null,
        },
      ],
      breaks: [],
    });
    expect(computeTimeline(d)[0].start).toBe("2026-12-05T09:30:00+01:00");
  });

  it("gère le changement d'heure en cours de journée (passage à l'heure d'été)", () => {
    const d = draft({
      days: [
        {
          dayIndex: 1,
          date: "2026-03-29",
          startTime: "09:30",
          targetEndTime: null,
          roundCount: 1,
          categoryIds: null,
        },
      ],
      breaks: [],
    });
    expect(computeTimeline(d)[0].start).toBe("2026-03-29T09:30:00+02:00");
  });

  it("ordonne plusieurs blocs au même point par sortOrder", () => {
    const d = draft({
      breaks: [
        brk({ afterRound: 4, minutes: 10, label: "B", sortOrder: 2 }),
        brk({ afterRound: 4, minutes: 5, label: "A", sortOrder: 1 }),
      ],
    });
    const t = computeTimeline(d);
    const labels = t.filter((e) => e.kind !== "round").map((e) => e.label);
    expect(labels).toEqual(["A", "B"]);
    const r5 = t.find((e) => e.round === 5)!;
    expect(hhmm(r5.start)).toBe("14:33");
  });

  it("place un bloc afterRound 0 au début de la journée", () => {
    const d = draft({
      breaks: [brk({ afterRound: 0, minutes: 10, label: "Accueil" })],
    });
    const t = computeTimeline(d);
    expect(t[0].label).toBe("Accueil");
    expect(hhmm(t[1].start)).toBe("13:40");
  });

  it("conserve breakIndex (position dans le tableau des blocs)", () => {
    const t = computeTimeline(draft());
    expect(
      t.filter((e) => e.kind !== "round").map((e) => e.breakIndex),
    ).toEqual([0, 1, 2]);
  });

  it("le jour 2 recommence à son heure de début, avec les tours numérotés à la suite", () => {
    const d = draft({
      roundMinutes: 10,
      days: [
        {
          dayIndex: 1,
          date: "2026-06-20",
          startTime: "10:00",
          targetEndTime: null,
          roundCount: 2,
          categoryIds: null,
        },
        {
          dayIndex: 2,
          date: "2026-06-21",
          startTime: "09:00",
          targetEndTime: null,
          roundCount: 2,
          categoryIds: null,
        },
      ],
      breaks: [
        brk({ dayIndex: 2, afterRound: 3, minutes: 30, label: "Pause" }),
      ],
    });
    const t = computeTimeline(d);
    const rounds = t.filter((e) => e.kind === "round");
    expect(rounds.map((e) => e.round)).toEqual([1, 2, 3, 4]);
    expect(rounds[2].start).toBe("2026-06-21T09:00:00+02:00");
    expect(hhmm(rounds[3].start)).toBe("09:40");
    expect(rounds[3].dayIndex).toBe(2);
  });
});

describe("dayOverrun", () => {
  const withTarget = (target: string | null) =>
    draft({
      days: [
        {
          dayIndex: 1,
          date: "2026-06-20",
          startTime: "13:30",
          targetEndTime: target,
          roundCount: 12,
          categoryIds: null,
        },
      ],
    });

  it("null sans heure souhaitée", () => {
    expect(dayOverrun(withTarget(null), 1)).toBeNull();
  });

  it("null sans dépassement", () => {
    expect(dayOverrun(withTarget("16:44"), 1)).toBeNull();
    expect(dayOverrun(withTarget("17:00"), 1)).toBeNull();
  });

  it("null pour un jour inconnu", () => {
    expect(dayOverrun(withTarget("16:00"), 9)).toBeNull();
  });

  it("fin souhaitée 16:00 : 44 minutes de dépassement et suggestions", () => {
    const r = dayOverrun(withTarget("16:00"), 1)!;
    expect(r.endTime).toBe("16:44");
    expect(r.overMinutes).toBe(44);
    // 150 min dispo - 50 min de blocs = 100 min pour 12 tours -> 8 min
    expect(r.suggestions.roundMinutes).toBe(8);
    // ceil(44 / 12) = 4 tours
    expect(r.suggestions.roundsToRemove).toBe(4);
  });

  it("roundMinutes null si même 1 minute par tour ne tient pas", () => {
    const r = dayOverrun(withTarget("14:30"), 1)!;
    expect(r.overMinutes).toBe(134);
    expect(r.suggestions.roundMinutes).toBeNull();
    expect(r.suggestions.roundsToRemove).toBe(12);
  });
});

describe("defaultRoundMinutes", () => {
  const ws = (p: Partial<WorkshopRef>): WorkshopRef => ({
    id: "x",
    label: "A",
    locationLabel: "",
    ruleType: "versus",
    durationMinutes: 10,
    inRotation: true,
    isRupture: false,
    ruptureFormat: "together",
    ...p,
  });

  it("max des durées en rotation + 2", () => {
    expect(
      defaultRoundMinutes([
        ws({ durationMinutes: 8 }),
        ws({ durationMinutes: 12 }),
      ]),
    ).toBe(14);
  });

  it("ignore les ateliers hors rotation", () => {
    expect(
      defaultRoundMinutes([
        ws({ durationMinutes: 8 }),
        ws({ durationMinutes: 40, inRotation: false }),
      ]),
    ).toBe(10);
  });

  it("14 si aucun atelier en rotation", () => {
    expect(defaultRoundMinutes([])).toBe(14);
    expect(defaultRoundMinutes([ws({ inRotation: false })])).toBe(14);
  });
});

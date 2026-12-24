import { describe, expect, it } from "vitest";
import type { ClosureSnapshot } from "@/lib/closure/results";
import { cumulatedGap, dayTimings, type DayTiming, type LiveEvent } from "@/lib/stats/organisation";

// Jour 1 (20 juin) prévu 09:00-10:00, jour 2 (21 juin) prévu 09:00-09:30 (heure de Paris, UTC+2).
const at = (day: number, hhmm: string) => `2030-06-${19 + day}T${hhmm}:00+02:00`;
const iso = (day: number, hhmm: string) => new Date(at(day, hhmm)).toISOString();

const entry = (dayIndex: number, round: number, start: string, end: string) => ({
  dayIndex,
  kind: "round",
  round,
  breakIndex: null,
  label: `Tour ${round}`,
  start: at(dayIndex, start),
  end: at(dayIndex, end),
});
const snapshot: Pick<ClosureSnapshot, "days" | "timeline"> = {
  days: [
    { dayIndex: 2, date: "2030-06-21", categoryIds: null },
    { dayIndex: 1, date: "2030-06-20", categoryIds: null },
  ],
  timeline: [
    entry(1, 1, "09:00", "09:30"),
    entry(1, 2, "09:30", "10:00"),
    entry(2, 3, "09:00", "09:15"),
    entry(2, 4, "09:15", "09:30"),
  ],
};

const base = { dayIndex: null, slot: null, delayMinutes: null, status: null };
const launch = (day: number, hhmm: string, slotMinutes: number, round = 1): LiveEvent => ({
  ...base,
  at: at(day, hhmm),
  kind: "launch",
  dayIndex: day,
  slot: { kind: "round", round, breakIndex: null, slotSeconds: slotMinutes * 60 },
});
const ev = (day: number, hhmm: string, kind: "pause" | "resume" | "stop"): LiveEvent => ({
  ...base,
  at: at(day, hhmm),
  kind,
  dayIndex: day,
});
const delay = (day: number, hhmm: string, minutes: number): LiveEvent => ({
  ...base,
  at: at(day, hhmm),
  kind: "delay",
  dayIndex: day,
  delayMinutes: minutes,
});
const status = (day: number, hhmm: string, value: string): LiveEvent => ({
  ...base,
  at: at(day, hhmm),
  kind: "status",
  status: value,
});

const day1 = (events: LiveEvent[]) => dayTimings(events, snapshot).find((d) => d.dayIndex === 1)!;

describe("dayTimings", () => {
  it("début = premier lancement ; fin = dernier lancement + durée + pauses de ce créneau ; écart, pauses, retards", () => {
    const events = [
      status(1, "08:50", "in_progress"),
      launch(1, "09:05", 30, 1),
      ev(1, "09:10", "pause"),
      ev(1, "09:13", "resume"),
      delay(1, "09:14", 5),
      launch(1, "09:36", 30, 2),
      ev(1, "09:40", "pause"),
      ev(1, "09:44", "resume"),
      delay(1, "09:50", -2),
      delay(2, "08:00", 3),
    ];
    expect(day1(events)).toEqual({
      dayIndex: 1,
      plannedMinutes: 60,
      actual: {
        start: iso(1, "09:05"),
        end: iso(1, "10:10"),
        minutes: 65,
        gapMinutes: 5,
        pausedMinutes: 7,
        manualDelays: 2,
      },
    });
  });

  it("journées dans l'ordre ; journée sans événement : actual null", () => {
    const days = dayTimings([launch(1, "09:00", 30)], snapshot);
    expect(days.map((d) => d.dayIndex)).toEqual([1, 2]);
    expect(days[1]).toEqual({ dayIndex: 2, plannedMinutes: 30, actual: null });
    expect(dayTimings([], snapshot).every((d) => d.actual === null)).toBe(true);
  });

  it("journée avec retards manuels mais sans lancement : actual null", () => {
    expect(day1([delay(1, "09:00", 5)]).actual).toBeNull();
  });

  it("journal sans lancement du premier créneau du jour (journée en cours à la migration) : actual null", () => {
    const events = [launch(1, "09:30", 30, 2), ev(1, "09:40", "pause"), ev(1, "09:45", "resume")];
    expect(day1(events).actual).toBeNull();
    // Le premier créneau lancé mais pas en premier : la journée reste mesurée.
    expect(day1([launch(1, "09:30", 30, 2), launch(1, "09:00", 30)]).actual).not.toBeNull();
    // Un lancement du même tour un autre jour ne compte pas pour cette journée.
    expect(day1([{ ...launch(1, "09:00", 30), dayIndex: 2 }, launch(1, "09:30", 30, 2)]).actual).toBeNull();
  });

  it("premier créneau du jour : pause d'abord (breakIndex), bloc sans durée ignoré", () => {
    const withBreak: Pick<ClosureSnapshot, "days" | "timeline"> = {
      days: [{ dayIndex: 1, date: "2030-06-20", categoryIds: null }],
      timeline: [
        { ...entry(1, 1, "09:10", "09:40") },
        {
          dayIndex: 1,
          kind: "story",
          round: null,
          breakIndex: 0,
          label: "11 Story",
          start: at(1, "08:50"),
          end: at(1, "08:50"),
        },
        {
          dayIndex: 1,
          kind: "pause",
          round: null,
          breakIndex: 1,
          label: "Échauffement",
          start: at(1, "09:00"),
          end: at(1, "09:10"),
        },
      ],
    };
    const brk = (hhmm: string, breakIndex: number): LiveEvent => ({
      ...base,
      at: at(1, hhmm),
      kind: "launch",
      dayIndex: 1,
      slot: { kind: "break", round: null, breakIndex, slotSeconds: 600 },
    });
    expect(dayTimings([launch(1, "09:10", 30)], withBreak)[0].actual).toBeNull();
    expect(dayTimings([brk("09:00", 0), launch(1, "09:10", 30)], withBreak)[0].actual).toBeNull();
    expect(dayTimings([brk("09:00", 1), launch(1, "09:10", 30)], withBreak)[0].actual).toMatchObject({
      start: iso(1, "09:00"),
      end: iso(1, "09:40"),
    });
  });

  it("journée qui commence par la phase finale : un lancement de périodes finales en est le premier créneau", () => {
    const finalsDay: Pick<ClosureSnapshot, "days" | "timeline"> = {
      days: [{ dayIndex: 1, date: "2030-06-20", categoryIds: null }],
      timeline: [
        {
          dayIndex: 1,
          kind: "finals",
          round: null,
          breakIndex: 0,
          label: "Finales",
          start: at(1, "09:00"),
          end: at(1, "12:00"),
        },
      ],
    };
    const final: LiveEvent = {
      ...base,
      at: at(1, "09:05"),
      kind: "launch",
      dayIndex: 1,
      slot: { kind: "final", round: null, breakIndex: null, slotSeconds: 360 },
    };
    expect(dayTimings([final], finalsDay)[0].actual).toMatchObject({ start: iso(1, "09:05"), minutes: 6 });
  });

  it("arrêt avant la fin du dernier créneau : fin = arrêt ; arrêt après : fin du créneau", () => {
    expect(day1([launch(1, "09:00", 30), launch(1, "09:30", 30, 2), ev(1, "09:45", "stop")]).actual).toMatchObject({
      end: iso(1, "09:45"),
      minutes: 45,
      gapMinutes: -15,
    });
    expect(day1([launch(1, "09:00", 30), launch(1, "09:30", 30, 2), ev(1, "10:20", "stop")]).actual).toMatchObject({
      end: iso(1, "10:00"),
      minutes: 60,
      gapMinutes: 0,
    });
  });

  it("lancement puis arrêt d'un créneau antérieur : la fin suit le dernier créneau lancé", () => {
    const events = [launch(1, "09:00", 30), ev(1, "09:10", "stop"), launch(1, "09:30", 30, 2)];
    expect(day1(events).actual).toMatchObject({ start: iso(1, "09:00"), end: iso(1, "10:00"), minutes: 60 });
  });

  it("pause jamais reprise puis arrêt : comptée jusqu'à l'arrêt", () => {
    const events = [launch(1, "09:00", 30), launch(1, "09:30", 30, 2), ev(1, "09:40", "pause"), ev(1, "09:50", "stop")];
    expect(day1(events).actual).toMatchObject({ end: iso(1, "09:50"), minutes: 50, pausedMinutes: 10 });
  });

  it("pause jamais reprise puis fin du tournoi : comptée jusqu'à la fin", () => {
    const events = [
      launch(1, "09:00", 30),
      launch(1, "09:30", 30, 2),
      ev(1, "09:40", "pause"),
      status(1, "10:30", "finished"),
    ];
    expect(day1(events).actual).toMatchObject({ end: iso(1, "10:30"), minutes: 90, pausedMinutes: 50 });
  });

  it("pause jamais reprise, rien ensuite (ou un lancement d'un autre jour) : créneau fini à la pause", () => {
    const paused = [launch(1, "09:00", 30), launch(1, "09:30", 30, 2), ev(1, "09:40", "pause")];
    expect(day1(paused).actual).toMatchObject({ end: iso(1, "09:40"), minutes: 40, pausedMinutes: 0 });
    expect(day1([...paused, launch(2, "09:00", 15, 3)]).actual).toMatchObject({
      end: iso(1, "09:40"),
      pausedMinutes: 0,
    });
  });

  it("pause close par le lancement suivant du même jour : comptée jusqu'à ce lancement", () => {
    const events = [launch(1, "09:00", 30), ev(1, "09:20", "pause"), launch(1, "09:35", 30, 2)];
    expect(day1(events).actual).toMatchObject({ end: iso(1, "10:05"), minutes: 65, pausedMinutes: 15 });
  });

  it("événements dans le désordre : triés par heure", () => {
    const events = [launch(1, "09:30", 30, 2), launch(1, "09:00", 30)];
    expect(day1(events).actual).toMatchObject({ start: iso(1, "09:00"), end: iso(1, "10:00") });
  });

  it("phase finale : lancement compté avec sa durée", () => {
    const final: LiveEvent = {
      ...base,
      at: at(1, "10:00"),
      kind: "launch",
      dayIndex: 1,
      slot: { kind: "final", round: null, breakIndex: null, slotSeconds: 360 },
    };
    expect(day1([launch(1, "09:00", 30), final]).actual).toMatchObject({ end: iso(1, "10:06"), minutes: 66 });
  });
});

describe("cumulatedGap", () => {
  const measured = (dayIndex: number, gapMinutes: number): DayTiming => ({
    dayIndex,
    plannedMinutes: 60,
    actual: { start: "", end: "", minutes: 60 + gapMinutes, gapMinutes, pausedMinutes: 0, manualDelays: 0 },
  });
  it("somme des écarts des journées mesurées", () => {
    expect(cumulatedGap([measured(1, 5), { dayIndex: 2, plannedMinutes: 30, actual: null }, measured(3, -2)])).toBe(3);
  });
  it("aucune journée mesurée : null", () => {
    expect(cumulatedGap([{ dayIndex: 1, plannedMinutes: 30, actual: null }])).toBeNull();
    expect(cumulatedGap([])).toBeNull();
  });
});

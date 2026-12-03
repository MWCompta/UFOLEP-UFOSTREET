import type { Scenario, ScheduleDay } from "./types";

const DEFAULT_START_TIME = "09:30";

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return (
    Math.round(
      (Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000,
    ) + 1
  );
}

export function scenarioAvailable(
  scenario: Scenario,
  tournamentDays: number,
  categoryCount: number,
): boolean {
  if (scenario === "single_day") return true;
  if (tournamentDays < 2) return false;
  if (scenario === "category_per_day") return categoryCount >= 2;
  return true;
}

export function buildDays(
  scenario: Scenario,
  input: {
    startsOn: string;
    endsOn: string;
    categoryIds: string[];
    rotationWorkshops: number;
    startTime?: string;
  },
): ScheduleDay[] {
  const n = input.rotationWorkshops;
  const startTime = input.startTime ?? DEFAULT_START_TIME;
  const available = Math.max(1, daysBetween(input.startsOn, input.endsOn));
  const make = (
    i: number,
    roundCount: number,
    categoryIds: string[] | null,
  ): ScheduleDay => ({
    dayIndex: i + 1,
    date: addDays(input.startsOn, i),
    startTime,
    targetEndTime: null,
    roundCount,
    categoryIds,
  });

  // Un tournoi d'un seul jour ne peut accueillir qu'une journée complète.
  if (scenario === "single_day" || available < 2) return [make(0, n, null)];

  switch (scenario) {
    case "split_two_days":
      return [
        make(0, Math.ceil(n / 2), null),
        make(1, Math.floor(n / 2), null),
      ];
    case "rotation_then_finals":
      return [make(0, n, null), make(1, 0, null)];
    case "category_per_day": {
      const cats = input.categoryIds;
      const count = Math.max(1, Math.min(available, cats.length));
      return Array.from({ length: count }, (_, i) =>
        make(
          i,
          n,
          cats.length === 0
            ? null
            : i === count - 1
              ? cats.slice(i)
              : [cats[i]],
        ),
      );
    }
    case "full_each_day":
      return Array.from({ length: available }, (_, i) => make(i, n, null));
  }
}

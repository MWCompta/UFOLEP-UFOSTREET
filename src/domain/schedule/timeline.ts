import type { BreakKind, ScheduleDraft, WorkshopRef } from "./types";

export type TimelineEntry = {
  dayIndex: number;
  kind: "round" | BreakKind;
  round?: number;
  breakIndex?: number;
  label: string;
  /** ISO Europe/Paris */
  start: string;
  end: string;
};

const TIME_ZONE = "Europe/Paris";

export function defaultRoundMinutes(workshops: WorkshopRef[]): number {
  const durations = workshops
    .filter((w) => w.inRotation)
    .map((w) => w.durationMinutes);
  return durations.length === 0 ? 14 : Math.max(...durations) + 2;
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

function formatHHMM(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

type OffsetOf = (utcMs: number) => number;

/** Décalage lu dans « GMT+02:00 » (longOffset) ou « GMT+2 » (shortOffset) ; « GMT » seul = 0. */
function offsetFromZoneName(format: Intl.DateTimeFormat): OffsetOf {
  return (utcMs) => {
    const part =
      format
        .formatToParts(new Date(utcMs))
        .find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const m = /GMT(?:([+-])(\d{1,2})(?::?(\d{2}))?)?/.exec(part);
    if (!m || !m[1]) return 0;
    return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
  };
}

/** Dernier recours : écart entre l'heure murale de Paris et l'heure UTC du même instant. */
function computedOffset(): OffsetOf {
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (utcMs) => {
    const at = Math.floor(utcMs / 60000) * 60000;
    const parts = Object.fromEntries(
      format.formatToParts(new Date(at)).map((p) => [p.type, p.value]),
    );
    const wall = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
    );
    return Math.round((wall - at) / 60000);
  };
}

let offsetOf: OffsetOf | null = null;

/**
 * Créé au premier usage, jamais au chargement du module : les anciens
 * navigateurs (Safari < 15.4) refusent `timeZoneName: "longOffset"` par une
 * RangeError, qui ferait échouer toute la page. Repli : shortOffset, puis
 * calcul à partir de l'heure murale.
 */
function offsetFinder(): OffsetOf {
  if (offsetOf) return offsetOf;
  for (const timeZoneName of ["longOffset", "shortOffset"] as const) {
    try {
      offsetOf = offsetFromZoneName(
        new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName }),
      );
      return offsetOf;
    } catch {
      // Option non prise en charge : essai suivant.
    }
  }
  offsetOf = computedOffset();
  return offsetOf;
}

/** Décalage Europe/Paris (en minutes) à un instant UTC donné. */
function parisOffsetMinutes(utcMs: number): number {
  return offsetFinder()(utcMs);
}

/** Heure murale Europe/Paris (date + minutes depuis minuit, débordement permis) -> ISO avec décalage. */
export function toParisIso(date: string, minutes: number): string {
  const [y, mo, d] = date.split("-").map(Number);
  const wall = new Date(Date.UTC(y, mo - 1, d, 0, minutes));
  const wallMs = wall.getTime();
  // Deux passes pour absorber les heures proches d'un changement d'heure.
  let offset = parisOffsetMinutes(wallMs);
  offset = parisOffsetMinutes(wallMs - offset * 60000);
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return (
    `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())}` +
    `T${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}:00` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

type Slot = {
  kind: TimelineEntry["kind"];
  round?: number;
  breakIndex?: number;
  label: string;
  minutes: number;
};

/** Séquence ordonnée (tours et blocs) d'un jour, sans horaires. */
function daySlots(draft: ScheduleDraft, dayIndex: number): Slot[] {
  const days = [...draft.days].sort((a, b) => a.dayIndex - b.dayIndex);
  let r0 = 0;
  let day = undefined as (typeof days)[number] | undefined;
  for (const d of days) {
    if (d.dayIndex === dayIndex) {
      day = d;
      break;
    }
    r0 += d.roundCount;
  }
  if (!day) return [];
  const r1 = r0 + day.roundCount;

  const blocks = draft.breaks
    .map((b, breakIndex) => ({ b, breakIndex }))
    .filter(({ b }) => b.dayIndex === dayIndex);
  // Un bloc placé avant ou sur le dernier tour de la veille ouvre la journée.
  const at = (round: number) =>
    blocks
      .filter(({ b }) =>
        round === r0 ? b.afterRound <= r0 : b.afterRound === round,
      )
      .sort(
        (x, y) => x.b.sortOrder - y.b.sortOrder || x.breakIndex - y.breakIndex,
      )
      .map(
        ({ b, breakIndex }): Slot => ({
          kind: b.kind,
          breakIndex,
          label: b.label,
          minutes: b.minutes,
        }),
      );

  const slots: Slot[] = [...at(r0)];
  for (let r = r0 + 1; r <= r1; r++) {
    slots.push({
      kind: "round",
      round: r,
      label: `Tour ${r}`,
      minutes: draft.roundMinutes,
    });
    slots.push(...at(r));
  }
  return slots;
}

export function computeTimeline(draft: ScheduleDraft): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const day of [...draft.days].sort((a, b) => a.dayIndex - b.dayIndex)) {
    let cursor = toMinutes(day.startTime);
    for (const s of daySlots(draft, day.dayIndex)) {
      const entry: TimelineEntry = {
        dayIndex: day.dayIndex,
        kind: s.kind,
        label: s.label,
        start: toParisIso(day.date, cursor),
        end: toParisIso(day.date, cursor + s.minutes),
      };
      if (s.round !== undefined) entry.round = s.round;
      if (s.breakIndex !== undefined) entry.breakIndex = s.breakIndex;
      entries.push(entry);
      cursor += s.minutes;
    }
  }
  return entries;
}

export function dayOverrun(
  draft: ScheduleDraft,
  dayIndex: number,
): {
  endTime: string;
  overMinutes: number;
  suggestions: { roundMinutes: number | null; roundsToRemove: number };
} | null {
  const day = draft.days.find((d) => d.dayIndex === dayIndex);
  if (!day || !day.targetEndTime) return null;

  const slots = daySlots(draft, dayIndex);
  const start = toMinutes(day.startTime);
  const total = slots.reduce((sum, s) => sum + s.minutes, 0);
  const end = start + total;
  const over = end - toMinutes(day.targetEndTime);
  if (over <= 0) return null;

  const blockMinutes = slots
    .filter((s) => s.kind !== "round")
    .reduce((sum, s) => sum + s.minutes, 0);
  const available = toMinutes(day.targetEndTime) - start - blockMinutes;
  const fit = day.roundCount > 0 ? Math.floor(available / day.roundCount) : 0;

  return {
    endTime: formatHHMM(end),
    overMinutes: over,
    suggestions: {
      roundMinutes: fit >= 1 ? fit : null,
      roundsToRemove: Math.min(
        day.roundCount,
        Math.ceil(over / draft.roundMinutes),
      ),
    },
  };
}

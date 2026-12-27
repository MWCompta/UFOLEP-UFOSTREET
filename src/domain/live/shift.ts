import { plusSeconds } from "@/domain/ranking/deadlines";

/**
 * Retard cumulé d'un jour : décale les instants du jour `dayIndex` dont
 * l'instant **prévu** (celui du planning publié) est ≥ `fromStart`.
 * Plusieurs retards d'un même jour se cumulent.
 */
export type DayDelay = { dayIndex: number; seconds: number; fromStart: string };

/** Secondes de retard du jour qui s'appliquent à un instant prévu. */
export function delaySeconds(iso: string, dayIndex: number, delays: DayDelay[]): number {
  const t = Date.parse(iso);
  let seconds = 0;
  for (const d of delays) if (d.dayIndex === dayIndex && t >= Date.parse(d.fromStart)) seconds += d.seconds;
  return seconds;
}

/** Décale un instant ISO du total des retards du jour qui l'atteignent ; garde le décalage horaire. */
export function shiftInstant(iso: string, dayIndex: number, delays: DayDelay[]): string {
  const seconds = delaySeconds(iso, dayIndex, delays);
  return seconds === 0 ? iso : plusSeconds(iso, seconds);
}

/**
 * Sous-ensemble de l'instantané publié que le retard décale : satisfait par
 * `PublishedSnapshot` et par l'instantané zod de `lib/schedule/published.ts`
 * (rupture sans horaires, `rounds` facultatif).
 */
export type ShiftableSnapshot = {
  timeline?: { dayIndex: number; round?: number | null; breakIndex?: number | null; start: string; end: string }[];
  rounds?: { round: number; dayIndex: number; start?: string; end: string }[];
  breaks?: { breakIndex: number; dayIndex?: number; start?: string | null; end?: string | null }[];
  matches: {
    phase: "rotation" | "rupture";
    round: number | null;
    breakIndex: number | null;
    dayIndex?: number | null;
    start?: string | null;
    end?: string | null;
    teams: { plannedAt: string | null }[];
  }[];
};

/**
 * Copie du planning dont les instants sont décalés par les retards du jour.
 * Un créneau du déroulé est décalé en entier (début et fin) si son début prévu est ≥ `fromStart`.
 * Appliquée à la lecture, avant tout calcul (délais, repos, affichages).
 */
export function shiftSnapshot<S extends ShiftableSnapshot>(snapshot: S, delays: DayDelay[]): S {
  if (delays.length === 0) return snapshot;
  const roundDay = new Map<number, number>();
  const breakDay = new Map<number, number>();
  const roundStart = new Map<number, string>();
  const breakStart = new Map<number, string>();
  for (const r of snapshot.rounds ?? []) {
    roundDay.set(r.round, r.dayIndex);
    if (r.start !== undefined) roundStart.set(r.round, r.start);
  }
  for (const e of snapshot.timeline ?? []) {
    if (e.round != null) {
      roundDay.set(e.round, e.dayIndex);
      roundStart.set(e.round, e.start);
    }
    if (e.breakIndex != null) {
      breakDay.set(e.breakIndex, e.dayIndex);
      breakStart.set(e.breakIndex, e.start);
    }
  }
  for (const b of snapshot.breaks ?? []) {
    if (b.dayIndex !== undefined) breakDay.set(b.breakIndex, b.dayIndex);
    if (b.start) breakStart.set(b.breakIndex, b.start);
  }

  // Une entrée du déroulé (début et fin) est décalée selon son début prévu : le
  // créneau en cours quand le retard est saisi garde sa fin, la suite avance.
  const moved = (iso: string | null | undefined, refStart: string | null | undefined, day: number | undefined) => {
    if (iso == null || refStart == null || day === undefined) return iso;
    const sec = delaySeconds(refStart, day, delays);
    return sec === 0 ? iso : plusSeconds(iso, sec);
  };

  const out = {
    ...snapshot,
    ...(snapshot.timeline && {
      timeline: snapshot.timeline.map((e) => ({
        ...e,
        start: moved(e.start, e.start, e.dayIndex)!,
        end: moved(e.end, e.start, e.dayIndex)!,
      })),
    }),
    ...(snapshot.rounds && {
      rounds: snapshot.rounds.map((r) => {
        const ref = roundStart.get(r.round);
        return {
          ...r,
          ...(r.start !== undefined && { start: moved(r.start, ref, r.dayIndex)! }),
          end: moved(r.end, ref, r.dayIndex)!,
        };
      }),
    }),
    ...(snapshot.breaks && {
      breaks: snapshot.breaks.map((b) => {
        const day = b.dayIndex ?? breakDay.get(b.breakIndex);
        const ref = breakStart.get(b.breakIndex);
        return {
          ...b,
          ...("start" in b && { start: moved(b.start, ref, day) }),
          ...("end" in b && { end: moved(b.end, ref, day) }),
        };
      }),
    }),
    matches: snapshot.matches.map((m) => {
      const isRot = m.phase === "rotation";
      const day = m.dayIndex ?? (isRot ? roundDay.get(m.round ?? -1) : breakDay.get(m.breakIndex ?? -1));
      const ref = m.start ?? (isRot ? roundStart.get(m.round ?? -1) : breakStart.get(m.breakIndex ?? -1));
      return {
        ...m,
        ...("start" in m && { start: moved(m.start, ref, day) }),
        ...("end" in m && { end: moved(m.end, ref, day) }),
        // plannedAt est un instant propre : décalé selon sa propre valeur.
        teams: m.teams.map((t) => ({
          ...t,
          plannedAt: t.plannedAt && day !== undefined ? shiftInstant(t.plannedAt, day, delays) : t.plannedAt,
        })),
      };
    }),
  };
  return out as S;
}

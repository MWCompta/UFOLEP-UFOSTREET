/**
 * Organisation d'un tournoi (spec module 6b § 6.4) : durée réelle de chaque journée mesurée sur le
 * journal du chrono (`tournament_organisation_stats`, migration `20261227001900_live_journal.sql`),
 * comparée à la durée prévue au planning publié. Fonction pure, calculée dans le navigateur.
 *
 * Le journal est lu dans l'ordre des heures. Un lancement ouvre un créneau (du jour qu'il porte) ;
 * pause, reprise et arrêt s'appliquent au créneau en cours. Par journée : début = premier lancement ;
 * fin = lancement du dernier créneau + sa durée + ses pauses, ou son arrêt s'il arrive avant.
 * Une pause jamais reprise compte jusqu'à l'arrêt, au lancement suivant du même jour ou au
 * changement de statut du tournoi (sa fin) ; sans rien de cela ensuite (journal coupé, ou lancement
 * d'un autre jour), le créneau est tenu pour fini au moment de la pause. Une journée sans lancement
 * n'est pas mesurée (`actual: null`, affichée « non disponible »), pas plus qu'une journée dont le
 * journal ne porte pas le lancement de son premier créneau (premier bloc du déroulé ayant une durée) :
 * journée en cours quand le journal a été mis en place, dont le début manque.
 */
import type { ClosureSnapshot } from "@/lib/closure/results";

/** Ligne du journal du chrono, telle que la renvoie `tournament_organisation_stats`. */
export type LiveEvent = {
  at: string;
  kind: "launch" | "pause" | "resume" | "stop" | "delay" | "status";
  dayIndex: number | null;
  /** Lancement : créneau lancé (`final` : périodes de phase finale). */
  slot: { kind: string; round: number | null; breakIndex: number | null; slotSeconds: number } | null;
  /** Retard manuel, en minutes. */
  delayMinutes: number | null;
  /** Changement de statut : nouveau statut du tournoi. */
  status: string | null;
};

export type DayTiming = {
  dayIndex: number;
  plannedMinutes: number;
  actual: {
    start: string;
    end: string;
    minutes: number;
    gapMinutes: number;
    pausedMinutes: number;
    manualDelays: number;
  } | null;
};

type Slot = { dayIndex: number; launchedAt: number; slotMs: number; pausedMs: number; stoppedAt: number | null };

const MINUTE = 60_000;

/** Créneaux lancés, dans l'ordre, avec leurs pauses et leur arrêt. */
function launchedSlots(events: LiveEvent[]): Slot[] {
  const sorted = events
    .map((e, i) => ({ e, t: Date.parse(e.at), i }))
    .filter((x) => !Number.isNaN(x.t))
    .sort((a, b) => a.t - b.t || a.i - b.i);
  const slots: Slot[] = [];
  let current: Slot | null = null;
  let pausedAt: number | null = null;
  // Pause jamais reprise et rien pour la clore : créneau fini au moment de la pause.
  const endAtPause = () => {
    if (current && pausedAt !== null) current.stoppedAt = pausedAt;
    pausedAt = null;
  };
  const closePause = (t: number) => {
    if (current && pausedAt !== null) current.pausedMs += t - pausedAt;
    pausedAt = null;
  };
  for (const { e, t } of sorted) {
    if (e.kind === "launch") {
      if (e.dayIndex === null) continue;
      if (current && current.dayIndex === e.dayIndex) closePause(t);
      else endAtPause();
      current = {
        dayIndex: e.dayIndex,
        launchedAt: t,
        slotMs: (e.slot?.slotSeconds ?? 0) * 1000,
        pausedMs: 0,
        stoppedAt: null,
      };
      slots.push(current);
    } else if (!current) {
      continue;
    } else if (e.kind === "pause") {
      if (pausedAt === null) pausedAt = t;
    } else if (e.kind === "resume") {
      closePause(t);
    } else if (e.kind === "stop") {
      closePause(t);
      current.stoppedAt ??= t;
      current = null;
    } else if (e.kind === "status" && pausedAt !== null) {
      closePause(t);
      current.stoppedAt ??= t;
      current = null;
    }
  }
  endAtPause();
  return slots;
}

type TimelineEntry = ClosureSnapshot["timeline"][number];

/** Premier créneau lançable du jour : le plus tôt des blocs ayant une durée (ordre du déroulé à égalité). */
function firstEntry(snapshot: Pick<ClosureSnapshot, "timeline">, dayIndex: number): TimelineEntry | null {
  let first: TimelineEntry | null = null;
  for (const e of snapshot.timeline) {
    if (e.dayIndex !== dayIndex || !(Date.parse(e.end) > Date.parse(e.start))) continue;
    if (first === null || Date.parse(e.start) < Date.parse(first.start)) first = e;
  }
  return first;
}

/** Le lancement porte-t-il ce créneau du déroulé ? (même correspondance que `_live_slot_entry`) */
function launches(e: LiveEvent, entry: TimelineEntry): boolean {
  if (e.kind !== "launch" || e.dayIndex !== entry.dayIndex || !e.slot) return false;
  if (entry.kind === "round") return e.slot.kind === "round" && e.slot.round === entry.round;
  if (entry.kind === "finals" && e.slot.kind === "final") return true;
  return e.slot.kind === "break" && e.slot.breakIndex === entry.breakIndex;
}

/** Durée prévue de chaque journée : du premier début au dernier horaire de fin de son déroulé publié. */
function plannedMinutes(snapshot: Pick<ClosureSnapshot, "timeline">, dayIndex: number): number {
  const entries = snapshot.timeline.filter((e) => e.dayIndex === dayIndex);
  if (entries.length === 0) return 0;
  const start = Math.min(...entries.map((e) => Date.parse(e.start)));
  const end = Math.max(...entries.map((e) => Date.parse(e.end)));
  return Math.round((end - start) / MINUTE);
}

/** Durée prévue et réelle de chaque journée du planning publié, dans l'ordre des journées. */
export function dayTimings(events: LiveEvent[], snapshot: Pick<ClosureSnapshot, "days" | "timeline">): DayTiming[] {
  const slots = launchedSlots(events);
  return [...snapshot.days]
    .sort((a, b) => a.dayIndex - b.dayIndex)
    .map(({ dayIndex }) => {
      const planned = plannedMinutes(snapshot, dayIndex);
      const daySlots = slots.filter((s) => s.dayIndex === dayIndex);
      const first = firstEntry(snapshot, dayIndex);
      const unmeasured = daySlots.length === 0 || (first !== null && !events.some((e) => launches(e, first)));
      if (unmeasured) return { dayIndex, plannedMinutes: planned, actual: null };
      const start = daySlots[0].launchedAt;
      const last = daySlots[daySlots.length - 1];
      const natural = last.launchedAt + last.slotMs + last.pausedMs;
      const end = last.stoppedAt !== null ? Math.min(natural, last.stoppedAt) : natural;
      const minutes = Math.round((end - start) / MINUTE);
      return {
        dayIndex,
        plannedMinutes: planned,
        actual: {
          start: new Date(start).toISOString(),
          end: new Date(end).toISOString(),
          minutes,
          gapMinutes: minutes - planned,
          pausedMinutes: Math.round(daySlots.reduce((sum, s) => sum + s.pausedMs, 0) / MINUTE),
          manualDelays: events.filter((e) => e.kind === "delay" && e.dayIndex === dayIndex).length,
        },
      };
    });
}

/** Retard cumulé : somme des écarts des journées mesurées ; null si aucune ne l'est. */
export function cumulatedGap(days: DayTiming[]): number | null {
  const measured = days.flatMap((d) => (d.actual ? [d.actual.gapMinutes] : []));
  return measured.length === 0 ? null : measured.reduce((sum, g) => sum + g, 0);
}

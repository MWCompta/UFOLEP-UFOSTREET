import type { PublishedSnapshot } from "@/domain/schedule/snapshot";

/**
 * Créneau du chrono : tour ou bloc du déroulé publié, ou « final » (périodes de phase
 * finale lancées ensemble, sans entrée du déroulé : round et breakIndex null).
 */
export type SlotRef = {
  dayIndex: number;
  kind: "round" | "break" | "final";
  round: number | null;
  breakIndex: number | null;
};

export type LiveStatus = "idle" | "running" | "paused" | "over";

export type LiveState = {
  status: LiveStatus;
  slot: SlotRef | null;
  startedAt: string | null;
  pausedAt: string | null;
  pausedSeconds: number;
  playSeconds: number;
  slotSeconds: number;
};

/** Secondes pendant lesquelles « fin de jeu » reste signalée après la phase de jeu. */
export const PLAY_ENDED_SECONDS = 10;

const sameSlot = (a: SlotRef, b: SlotRef) =>
  a.dayIndex === b.dayIndex && a.kind === b.kind && a.round === b.round && a.breakIndex === b.breakIndex;

/** Ce que `slotDurations` lit de l'instantané publié. */
export type SlotDurationsSnapshot = {
  timeline: Pick<
    PublishedSnapshot["timeline"][number],
    "dayIndex" | "kind" | "round" | "breakIndex" | "start" | "end"
  >[];
  matches: Pick<PublishedSnapshot["matches"][number], "phase" | "round" | "breakIndex" | "workshopId">[];
  workshops: Pick<PublishedSnapshot["workshops"][number], "id" | "durationMinutes">[];
};

function entryMatches(e: SlotDurationsSnapshot["timeline"][number], slot: SlotRef): boolean {
  if (e.dayIndex !== slot.dayIndex) return false;
  return slot.kind === "round"
    ? e.kind === "round" && e.round === slot.round
    : e.kind !== "round" && e.breakIndex === slot.breakIndex;
}

/**
 * Durées d'un créneau du déroulé. Rotation : durée du plus long atelier jouant
 * ce tour (plafonnée au créneau) ; rupture avec un seul atelier : sa durée ;
 * autre bloc : tout le créneau est du jeu (pas de phase de changement).
 */
export function slotDurations(
  snapshot: SlotDurationsSnapshot,
  slot: SlotRef,
): { playSeconds: number; slotSeconds: number } {
  const entry = snapshot.timeline.find((e) => entryMatches(e, slot));
  if (!entry) throw new Error("Créneau inconnu");
  const slotSeconds = Math.max(0, Math.round((Date.parse(entry.end) - Date.parse(entry.start)) / 1000));
  const workshopIds = new Set(
    snapshot.matches
      .filter((m) =>
        slot.kind === "round"
          ? m.phase === "rotation" && m.round === slot.round
          : m.phase === "rupture" && m.breakIndex === slot.breakIndex,
      )
      .map((m) => m.workshopId),
  );
  const minutes = snapshot.workshops.filter((w) => workshopIds.has(w.id)).map((w) => w.durationMinutes);
  const playMinutes =
    slot.kind === "round"
      ? minutes.length
        ? Math.max(...minutes)
        : null
      : workshopIds.size === 1 && minutes.length === 1
        ? minutes[0]
        : null;
  const playSeconds = playMinutes === null ? slotSeconds : Math.min(playMinutes * 60, slotSeconds);
  return { playSeconds, slotSeconds };
}

/** Chrono du créneau à l'instant `now` (corrigé de l'écart serveur par l'appelant). */
export function clockAt(
  state: LiveState,
  now: Date,
): {
  status: LiveStatus;
  phase: "play" | "change" | null;
  remainingSeconds: number;
  elapsedSeconds: number;
  playJustEnded: boolean;
} {
  const none = { phase: null, remainingSeconds: 0, elapsedSeconds: 0, playJustEnded: false } as const;
  if (state.status === "idle" || !state.startedAt) return { status: state.status, ...none };
  if (state.status === "over")
    return {
      status: "over",
      phase: null,
      remainingSeconds: 0,
      elapsedSeconds: state.slotSeconds,
      playJustEnded: false,
    };

  const ref = state.status === "paused" && state.pausedAt ? Date.parse(state.pausedAt) : now.getTime();
  const elapsed = Math.max(0, (ref - Date.parse(state.startedAt)) / 1000 - state.pausedSeconds);
  if (elapsed >= state.slotSeconds) {
    return {
      status: "over",
      phase: null,
      remainingSeconds: 0,
      elapsedSeconds: state.slotSeconds,
      playJustEnded: false,
    };
  }
  const hasChange = state.playSeconds < state.slotSeconds;
  const inPlay = elapsed < state.playSeconds;
  return {
    status: state.status,
    phase: inPlay || !hasChange ? "play" : "change",
    remainingSeconds: (inPlay ? state.playSeconds : state.slotSeconds) - elapsed,
    elapsedSeconds: elapsed,
    playJustEnded: hasChange && !inPlay && elapsed - state.playSeconds < PLAY_ENDED_SECONDS,
  };
}

/** Premier créneau du jour (ordre du déroulé) pas encore lancé ; null s'il n'en reste pas. */
export function nextSlot(snapshot: PublishedSnapshot, dayIndex: number, launched: SlotRef[]): SlotRef | null {
  for (const e of snapshot.timeline) {
    if (e.dayIndex !== dayIndex) continue;
    const slot: SlotRef =
      e.kind === "round"
        ? { dayIndex, kind: "round", round: e.round, breakIndex: null }
        : { dayIndex, kind: "break", round: null, breakIndex: e.breakIndex };
    if (!launched.some((l) => sameSlot(l, slot))) return slot;
  }
  return null;
}

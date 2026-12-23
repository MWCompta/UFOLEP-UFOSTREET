/**
 * Libellés du chrono et du retard (bandeaux compacts, table, écran géant),
 * calculés sans React à partir de l'état lu et de l'heure du serveur.
 */
import { clockAt, type LiveState, type LiveStatus, type SlotRef } from "@/domain/live/clock";
import type { DayDelay } from "@/domain/live/shift";

/** Retard total (secondes) du jour `dayIndex`. */
export function daySeconds(delays: DayDelay[], dayIndex: number): number {
  return delays.filter((d) => d.dayIndex === dayIndex).reduce((sum, d) => sum + d.seconds, 0);
}

/** « Retard : +12 min » / « Avance : 5 min » ; null si le retard du jour (arrondi à la minute) est nul. */
export function delayLabel(delays: DayDelay[], dayIndex: number): string | null {
  const minutes = Math.round(daySeconds(delays, dayIndex) / 60);
  if (minutes === 0) return null;
  return minutes > 0 ? `Retard : +${minutes} min` : `Avance : ${-minutes} min`;
}

/** Secondes restantes en mm:ss (arrondi à la seconde supérieure : 0:00 seulement à la fin). */
export function formatMmSs(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Entrées du déroulé publié utiles au libellé du créneau. */
export type ClockTimeline = { dayIndex: number; round: number | null; breakIndex: number | null; label: string }[];

/** Libellé du créneau (celui du déroulé publié, sinon « Tour N » / « Bloc » ; « Phase finale » pour des périodes). */
export function slotLabel(timeline: ClockTimeline, slot: SlotRef): string {
  if (slot.kind === "final") return "Phase finale";
  const entry = timeline.find((e) =>
    e.dayIndex !== slot.dayIndex
      ? false
      : slot.kind === "round"
        ? e.round === slot.round
        : e.round === null && e.breakIndex === slot.breakIndex,
  );
  if (entry) return entry.label;
  return slot.kind === "round" ? `Tour ${slot.round}` : "Bloc";
}

export type ClockView =
  | { waiting: true; text: "En attente du lancement" | "En attente du tour suivant" | "Fin de la période" }
  | {
      waiting: false;
      label: string;
      phase: "Jeu" | "Changement de station";
      time: string;
      paused: boolean;
      playJustEnded: boolean;
    };

/**
 * Affichage du chrono à l'instant `now` (heure du serveur) : « En attente du
 * lancement » avant tout créneau, « En attente du tour suivant » une fois le
 * créneau terminé (spec § 5.1 « Fin »).
 */
export function clockView(state: LiveState, timeline: ClockTimeline, now: Date): ClockView {
  const c = clockAt(state, now);
  if (c.status === "over")
    return { waiting: true, text: state.slot?.kind === "final" ? "Fin de la période" : "En attente du tour suivant" };
  if (c.status === "idle" || !state.slot || c.phase === null) return { waiting: true, text: "En attente du lancement" };
  return {
    waiting: false,
    label: slotLabel(timeline, state.slot),
    phase: c.phase === "play" ? "Jeu" : "Changement de station",
    time: formatMmSs(c.remainingSeconds),
    paused: c.status === "paused",
    playJustEnded: c.playJustEnded,
  };
}

export type PanelActions = {
  /** Statut du chrono (un créneau écoulé de lui-même est terminé, même si la base dit « running »). */
  status: LiveStatus;
  canPause: boolean;
  canResume: boolean;
  canStop: boolean;
  /** Lancer un créneau termine celui en cours : confirmation demandée. */
  confirmLaunch: boolean;
};

/** Actions de pilotage proposées à l'instant `now` (heure du serveur), d'après le chrono. */
export function panelActions(state: LiveState | null, now: Date): PanelActions {
  const status = state ? clockAt(state, now).status : "idle";
  const inProgress = status === "running" || status === "paused";
  return {
    status,
    canPause: status === "running",
    canResume: status === "paused",
    canStop: inProgress,
    confirmLaunch: inProgress,
  };
}

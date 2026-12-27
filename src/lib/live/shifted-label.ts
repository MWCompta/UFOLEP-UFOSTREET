/**
 * Heures affichées sur les pages publiques : l'heure prévue du planning publié,
 * décalée du retard du jour lu dans le navigateur (aucun calcul côté serveur).
 */
import { shiftInstant, type DayDelay } from "@/domain/live/shift";
import { plusSeconds } from "@/domain/ranking/deadlines";

const hhmm = (iso: string) => iso.slice(11, 16);

/**
 * Instant `iso` décalé comme le serait `refIso` (début prévu du créneau d'une entrée du
 * déroulé : début et fin se décalent ensemble). Sans `refIso`, `iso` se décale selon
 * sa propre valeur (heure de passage d'une équipe).
 */
export function shiftedIso(iso: string, dayIndex: number, delays: DayDelay[], refIso: string = iso): string {
  if (delays.length === 0) return iso;
  const seconds = (Date.parse(shiftInstant(refIso, dayIndex, delays)) - Date.parse(refIso)) / 1000;
  return seconds === 0 ? iso : plusSeconds(iso, seconds);
}

/** Heure décalée (HH:MM, Paris) et, si elle diffère, heure prévue (à barrer). */
export function shiftedLabel(
  iso: string,
  dayIndex: number,
  delays: DayDelay[],
  refIso: string = iso,
): { shown: string; planned: string | null } {
  const shown = hhmm(shiftedIso(iso, dayIndex, delays, refIso));
  const planned = hhmm(iso);
  return { shown, planned: shown === planned ? null : planned };
}

/** Plage « HH:MM-HH:MM » d'un créneau, décalée selon son début prévu ; l'heure seule pour un bloc sans durée. */
export function shiftedRangeLabel(
  start: string,
  end: string,
  dayIndex: number,
  delays: DayDelay[],
): { shown: string; planned: string | null } {
  const s = shiftedLabel(start, dayIndex, delays);
  // Bloc sans durée (en parallèle, ex. 11 Story) : l'heure seule, comme les fiches PDF.
  if (hhmm(start) === hhmm(end)) return s;
  const e = shiftedLabel(end, dayIndex, delays, start);
  const shown = `${s.shown}-${e.shown}`;
  const planned = `${hhmm(start)}-${hhmm(end)}`;
  return { shown, planned: shown === planned ? null : planned };
}

"use client";

import type { DayDelay } from "@/domain/live/shift";
import { shiftedLabel, shiftedRangeLabel } from "@/lib/live/shifted-label";
import { useLive } from "./LiveProvider";

const NO_DELAYS: DayDelay[] = [];

function Shifted({ label }: { label: { shown: string; planned: string | null } }) {
  if (!label.planned) return <>{label.shown}</>;
  return (
    <>
      {label.shown}{" "}
      <s className="font-normal text-muted">
        <span className="sr-only">prévu à </span>
        {label.planned}
      </s>
    </>
  );
}

/**
 * Heure (HH:MM, Paris) décalée du retard du jour, l'heure prévue barrée à côté si elle
 * diffère. `refIso` : début prévu du créneau dont fait partie l'instant (fin de créneau).
 * Sans lecture du déroulé : l'heure prévue, comme le rendu serveur.
 */
export function ShiftedTime({ iso, dayIndex, refIso }: { iso: string; dayIndex: number; refIso?: string }) {
  const { live } = useLive();
  return <Shifted label={shiftedLabel(iso, dayIndex, live?.delays ?? NO_DELAYS, refIso)} />;
}

/** Plage « HH:MM-HH:MM » d'un créneau, décalée du retard du jour. */
export function ShiftedRange({ start, end, dayIndex }: { start: string; end: string; dayIndex: number }) {
  const { live } = useLive();
  return <Shifted label={shiftedRangeLabel(start, end, dayIndex, live?.delays ?? NO_DELAYS)} />;
}

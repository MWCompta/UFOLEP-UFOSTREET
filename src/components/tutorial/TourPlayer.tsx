"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import type { TourStep } from "@/content/tutorial/tours";
import { markTourSeen } from "@/lib/tutorial/actions";
import { TOUR_REPLAY_PARAM } from "@/lib/tutorial/launch";
import type { TourId } from "@/lib/tutorial/types";
import { Tour } from "./Tour";

/**
 * Affiche la bulle d'un parcours : lancement automatique (`autoStart`, enregistré comme vu à la
 * fermeture, sans attendre, erreur ignorée) ou rejeu (`replay`, ou `?visite=<parcours>` dans
 * l'adresse : rien n'est enregistré). Fermée, la bulle ne revient qu'à un nouveau rejeu.
 */
export function TourPlayer({
  tourId,
  steps,
  autoStart,
  replay = false,
}: {
  tourId: TourId;
  steps: TourStep[];
  autoStart: boolean;
  replay?: boolean;
}) {
  const params = useSearchParams();
  const replaying = replay || params.get(TOUR_REPLAY_PARAM) === tourId;
  const [closed, setClosed] = useState(false);
  // Nouveau rejeu (l'adresse reprend `?visite=`) : la bulle se rouvre.
  const [wasReplaying, setWasReplaying] = useState(replaying);
  if (replaying !== wasReplaying) {
    setWasReplaying(replaying);
    if (replaying) setClosed(false);
  }

  const onClose = useCallback(() => {
    setClosed(true);
    if (autoStart) void markTourSeen(tourId).catch(() => {});
  }, [autoStart, tourId]);

  if (closed || !(autoStart || replaying) || steps.length === 0) return null;
  return <Tour tourId={tourId} steps={steps} onClose={onClose} />;
}

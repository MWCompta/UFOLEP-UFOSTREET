import { hasManagerRole, isArchitect, type SessionUser } from "@/lib/auth/session-model";
import type { TourId } from "./types";

/** Cookie qui empêche le lancement automatique des parcours (posé par les tests e2e). */
export const TOUR_OPT_OUT_COOKIE = "ufostreet-visite";
export const TOUR_OPT_OUT_VALUE = "off";

/** Paramètre d'adresse qui rejoue un parcours sans rien enregistrer (`?visite=decouverte`). */
export const TOUR_REPLAY_PARAM = "visite";

/**
 * Lancer le parcours automatiquement ? Non si opt-out, lecture des parcours vus en échec, personne
 * non connectée ou sans rôle de gestion, parcours déjà vu, ou administration sans être architecte.
 */
export function shouldAutoStart({
  tour,
  seen,
  user,
  optOut,
}: {
  tour: TourId;
  seen: Set<TourId> | null;
  user: SessionUser | null;
  optOut: boolean;
}): boolean {
  if (optOut || seen === null || !user || !hasManagerRole(user)) return false;
  if (seen.has(tour)) return false;
  if (tour === "administration" && !isArchitect(user)) return false;
  return true;
}

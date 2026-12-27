import { cookies } from "next/headers";
import { stepsFor } from "@/content/tutorial/tours";
import { getSessionUser } from "@/lib/auth/session";
import { hasManagerRole, isArchitect } from "@/lib/auth/session-model";
import { shouldAutoStart, TOUR_OPT_OUT_COOKIE, TOUR_OPT_OUT_VALUE } from "@/lib/tutorial/launch";
import { seenTours } from "@/lib/tutorial/seen";
import type { TourId } from "@/lib/tutorial/types";
import { TourPlayer } from "./TourPlayer";

/**
 * Lanceur d'un parcours du didacticiel (spec module 9 § 6), côté serveur : à la première visite
 * (`shouldAutoStart`), ou rejoué (`replay`, ou `?visite=<parcours>`). Rien pour une personne sans
 * rôle de gestion, ni pour l'administration hors architecte, ni sans étape à montrer.
 */
export async function TourLauncher({ tour, replay = false }: { tour: TourId; replay?: boolean }) {
  const user = await getSessionUser();
  if (!user || !hasManagerRole(user)) return null;
  if (tour === "administration" && !isArchitect(user)) return null;
  const steps = stepsFor(tour, user);
  if (steps.length === 0) return null;
  const [seen, jar] = await Promise.all([seenTours(), cookies()]);
  const optOut = jar.get(TOUR_OPT_OUT_COOKIE)?.value === TOUR_OPT_OUT_VALUE;
  const autoStart = shouldAutoStart({ tour, seen, user, optOut });
  return <TourPlayer tourId={tour} steps={steps} autoStart={autoStart} replay={replay} />;
}

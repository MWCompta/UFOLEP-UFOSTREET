import type { TournamentRow } from "@/lib/tournaments/access";

/** Les inscriptions en ligne sont-elles ouvertes (réglages valides, statut, date limite) ? */
export function isRegistrationOpen(
  t: Pick<TournamentRow, "status" | "settings" | "settingsValid">,
  now: Date,
): boolean {
  if (t.status !== "registration_open" || !t.settingsValid || !t.settings.registration.online) return false;
  const closesAt = t.settings.registration.closesAt;
  return closesAt === null || new Date(closesAt).getTime() > now.getTime();
}

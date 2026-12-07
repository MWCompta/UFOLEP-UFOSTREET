/** Statuts d'une équipe et leurs libellés (sans dépendance : utilisable dans le navigateur). */
export const TEAM_STATUSES = ["pending", "confirmed", "waitlisted", "rejected", "present", "forfeit"] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const TEAM_STATUS_LABELS: Record<TeamStatus, string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  waitlisted: "Liste d'attente",
  rejected: "Refusée",
  present: "Présente",
  forfeit: "Forfait",
};

/** Libellé français d'un statut ; le code brut seulement s'il est inconnu. */
export function teamStatusLabel(status: string): string {
  return Object.hasOwn(TEAM_STATUS_LABELS, status) ? TEAM_STATUS_LABELS[status as TeamStatus] : status;
}

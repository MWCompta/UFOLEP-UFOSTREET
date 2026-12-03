/** Famille « rupture » et règle « contract » (défis) : ces ateliers ne tournent pas par défaut. */
export function defaultInRotation(familyId: string, rule: { type?: string } | null | undefined): boolean {
  return familyId !== "rupture" && rule?.type !== "contract";
}

/**
 * Code d'erreur d'un échec d'écriture sur les ateliers. 23503 (clé étrangère) : l'atelier
 * figure encore au planning (rencontres ou blocs), la suppression est refusée.
 */
export function workshopWriteErrorCode(error: { code?: string }): string | null {
  if (error.code === "23503") return "WORKSHOP_IN_SCHEDULE";
  if (error.code === "23505") return "ACTIVITY_NAME_TAKEN";
  if (error.code === "42501") return "FORBIDDEN";
  return null;
}

/**
 * Lien vers l'onglet « Statistiques » d'un tournoi depuis la page « Saison » : même règle que
 * `can_manage_tournament` (architecte, ou chargé·e de tournoi du comité du tournoi) ; message d'une
 * lecture refusée. Fonctions pures.
 */
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { isArchitect, type SessionUser } from "@/lib/auth/session-model";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

/** null : tous les tournois (architecte) ; sinon comités où l'utilisateur est chargé·e de tournoi. */
export function statsCommitteeIds(user: SessionUser): string[] | null {
  if (isArchitect(user)) return null;
  const ids = user.roles
    .filter((r) => r.role === "tournament_manager" && r.committeeId !== null)
    .map((r) => r.committeeId as string);
  return [...new Set(ids)];
}

/** `statsTournamentIds` null : tous ; sinon le tournoi doit y figurer. */
export function canOpenStats(statsTournamentIds: readonly string[] | null, tournamentId: string): boolean {
  return statsTournamentIds === null || statsTournamentIds.includes(tournamentId);
}

/** Lecture refusée par la base (FORBIDDEN) : périmètre hors des droits de l'utilisateur. */
export const SCOPE_FORBIDDEN = "Accès non autorisé à ce périmètre.";

/** Message d'une lecture en erreur : refus de périmètre, autre code traduit, sinon message générique. */
export function readErrorMessage(error: { code?: string; message?: string }, fallback: string): string {
  const code = rpcErrorCode(error);
  if (code === "FORBIDDEN") return SCOPE_FORBIDDEN;
  return code ? tournamentErrorMessage(code) : fallback;
}

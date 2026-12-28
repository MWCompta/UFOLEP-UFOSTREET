/**
 * Identifiant de demande d'une rencontre libre : le même pour chaque nouvel essai de la même
 * sélection, dialogue rouvert compris (réponse perdue : la base renvoie la rencontre déjà créée).
 * Oublié dès que la création est confirmée, pour qu'une revanche crée une nouvelle rencontre.
 */
type Scope = { tournamentId: string; breakId: string; workshopId: string };

/** Repli quand la mémoire de session du navigateur est indisponible. */
const fallback = new Map<string, string>();

const keyOf = (s: Scope, teamIds: string[]) =>
  ["free-match", s.tournamentId, s.breakId, s.workshopId, ...[...teamIds].sort()].join(":");

export function freeMatchRequestId(scope: Scope, teamIds: string[]): string {
  const key = keyOf(scope, teamIds);
  let id = fallback.get(key);
  try {
    id = sessionStorage.getItem(key) ?? id;
  } catch {
    // Mémoire de session refusée : le repli suffit tant que la page reste ouverte.
  }
  id ??= crypto.randomUUID();
  fallback.set(key, id);
  try {
    sessionStorage.setItem(key, id);
  } catch {
    // Idem.
  }
  return id;
}

export function forgetFreeMatchRequest(scope: Scope, teamIds: string[]): void {
  const key = keyOf(scope, teamIds);
  fallback.delete(key);
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Idem.
  }
}

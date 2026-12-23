/**
 * Copie de secours du brouillon non enregistré, dans le sessionStorage de
 * l'onglet (clé par tournoi) : une erreur réseau ou une session expirée ne
 * fait pas perdre la saisie. Le stockage peut être absent ou bloqué
 * (navigation privée, cookies refusés) : toute erreur est ignorée.
 */
import type { PlannedMatch, ScheduleDraft } from "@/domain/schedule/types";

const key = (tournamentId: string) => `planning-brouillon:${tournamentId}`;

/** sessionStorage du navigateur, ou null s'il est inaccessible. */
export function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function writeLocalDraft(storage: Storage | null, tournamentId: string, draft: ScheduleDraft): void {
  try {
    storage?.setItem(key(tournamentId), JSON.stringify(draft));
  } catch {
    // Stockage plein ou bloqué : la copie de secours est seulement absente.
  }
}

export function readLocalDraft(storage: Storage | null, tournamentId: string): ScheduleDraft | null {
  try {
    const raw = storage?.getItem(key(tournamentId));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ScheduleDraft> | null;
    const valid =
      value !== null &&
      typeof value === "object" &&
      typeof value.settings === "object" &&
      value.settings !== null &&
      typeof value.roundMinutes === "number" &&
      Array.isArray(value.days) &&
      Array.isArray(value.breaks) &&
      Array.isArray(value.matches);
    if (!valid) return null;
    // Copie antérieure aux groupes de rencontre : le groupe est la catégorie.
    const matches = (value.matches as (PlannedMatch & { categoryId?: string })[]).map(({ categoryId, ...m }) =>
      m.groupId === undefined && categoryId !== undefined ? { ...m, groupId: categoryId } : m,
    );
    return { ...(value as ScheduleDraft), matches };
  } catch {
    return null;
  }
}

export function clearLocalDraft(storage: Storage | null, tournamentId: string): void {
  try {
    storage?.removeItem(key(tournamentId));
  } catch {
    // Stockage bloqué : rien à effacer.
  }
}

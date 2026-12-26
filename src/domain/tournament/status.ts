export const TOURNAMENT_STATUSES = [
  "draft",
  "registration_open",
  "registration_closed",
  "in_progress",
  "finished",
  "archived",
] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

const TRANSITIONS: Record<TournamentStatus, readonly TournamentStatus[]> = {
  draft: ["registration_open", "in_progress"],
  registration_open: ["registration_closed", "in_progress"],
  registration_closed: ["registration_open", "in_progress"],
  in_progress: ["finished"],
  finished: ["archived"],
  archived: [],
};

export function canTransition(from: TournamentStatus, to: TournamentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * Statuts proposés par le choix de statut de l'onglet Infos : « Terminé » d'un tournoi en cours passe par
 * « Terminer le tournoi » (avertissements), « Archivé » par « Archiver le tournoi » de l'onglet Résultats
 * (confirmation, action définitive).
 */
export function manualStatusTargets(from: TournamentStatus): TournamentStatus[] {
  return TOURNAMENT_STATUSES.filter(
    (s) => canTransition(from, s) && s !== "archived" && !(from === "in_progress" && s === "finished"),
  );
}

export const STATUS_LABELS: Record<TournamentStatus, string> = {
  draft: "Brouillon",
  registration_open: "Inscriptions ouvertes",
  registration_closed: "Inscriptions closes",
  in_progress: "En cours",
  finished: "Terminé",
  archived: "Archivé",
};

/** Tournoi clos (« Terminé » ou « Archivé ») : résultats publiés, onglet « Résultats » de l'espace. */
export function isClosed(status: TournamentStatus): boolean {
  return status === "finished" || status === "archived";
}

/** Suppression permise tant que le tournoi n'a pas commencé (même règle que tournaments_delete_guard). */
export function canDelete(status: TournamentStatus): boolean {
  return status === "draft" || status === "registration_open" || status === "registration_closed";
}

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

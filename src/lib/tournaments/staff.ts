import { parisLocalToIso } from "./paris-time";

/** Fin de validité par défaut d'un accès staff : 23:59:59 (Europe/Paris) le jour `endsOn` (AAAA-MM-JJ). */
export function defaultStaffExpiry(endsOn: string): Date {
  const iso = parisLocalToIso(`${endsOn}T23:59`);
  if (!iso) throw new Error("INVALID_DATE");
  return new Date(Date.parse(iso) + 59_000);
}

export const STAFF_ROLES = ["scorer", "scorekeeper", "reception"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  scorer: "Saisie des scores",
  scorekeeper: "Table de marque",
  reception: "Accueil / inscriptions sur place",
};

/** Cookie d'affichage unique du jeton en clair (« <id du jeton>.<jeton> »), durée de vie très courte. */
export const REVEAL_COOKIE = "staff_reveal";
export const REVEAL_TTL_SECONDS = 120;

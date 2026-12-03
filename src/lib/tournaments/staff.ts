import { parisLocalToIso } from "./paris-time";

/** Fin de validité par défaut d'un accès staff : 23:59:59 (Europe/Paris) le jour `endsOn` (AAAA-MM-JJ). */
export function defaultStaffExpiry(endsOn: string): Date {
  const iso = parisLocalToIso(`${endsOn}T23:59`);
  if (!iso) throw new Error("INVALID_DATE");
  return new Date(Date.parse(iso) + 59_000);
}

export const STAFF_ROLES = ["scorer", "scorekeeper", "reception", "full"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  scorer: "Saisie des scores",
  scorekeeper: "Table de marque",
  reception: "Accueil / inscriptions sur place",
  full: "Staff complet",
};

export const STAFF_ROLE_DESCRIPTIONS: Record<StaffRole, string> = {
  scorer: "Saisit les résultats des rencontres de ses ateliers.",
  scorekeeper: "Table de marque : voit toutes les rencontres, corrige les résultats, pilote le chrono et l'écran géant.",
  reception: "Accueil : pointe les équipes présentes, déclare les forfaits, inscrit des équipes sur place.",
  full: "Staff complet : accueil, saisie des scores et table de marque — tous les droits staff du tournoi.",
};

/** Rôles qui donnent accès à l'accueil (pointage, forfaits, inscriptions sur place). */
export const RECEPTION_ROLES: readonly StaffRole[] = ["reception", "full"];

/** Message affiché à la place du lien quand STAFF_TOKEN_KEY est absente ou invalide. */
export const STAFF_LINK_KEY_MISSING = "Réaffichage indisponible (clé de chiffrement absente).";

/** Cookie d'affichage unique du jeton en clair (« <id du jeton>.<jeton> »), durée de vie très courte. */
export const REVEAL_COOKIE = "staff_reveal";
export const REVEAL_TTL_SECONDS = 120;

/** Lien d'accès staff : le jeton est dans le fragment (#), qui n'atteint jamais le serveur ni ses journaux. */
export function staffAccessUrl(base: string, token: string): string {
  return `${base.replace(/\/+$/, "")}/staff/acces#${token}`;
}

/** Jeton lu dans `location.hash` (« #<jeton> »), ou null si absent ou de forme invalide (base64url, 200 max). */
export function parseStaffHash(hash: string): string | null {
  const token = hash.startsWith("#") ? hash.slice(1) : hash;
  return /^[A-Za-z0-9_-]{1,200}$/.test(token) ? token : null;
}

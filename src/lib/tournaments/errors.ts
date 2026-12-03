const MESSAGES: Record<string, string> = {
  // Création, duplication, statut
  INVALID_FORM: "Formulaire invalide : vérifiez les champs.",
  NO_CURRENT_SEASON: "Aucune saison courante n'est définie. Contactez l'administrateur de la plateforme.",
  NO_PROGRAM: "Le dispositif UFOSTREET est introuvable. Contactez l'administrateur de la plateforme.",
  FORBIDDEN: "Action non autorisée.",
  INVALID_STATUS_TRANSITION: "Ce changement de statut n'est pas possible.",
  INVALID_STATUS: "Statut invalide.",
  TOURNAMENT_NOT_DRAFT: "Seul un tournoi en brouillon peut être supprimé.",
  INVALID_TOURNAMENT: "Tournoi invalide : vérifiez le nom et les dates.",
  INVALID_SLUG: "Adresse du tournoi invalide.",
  SLUG_TAKEN: "Cette adresse de tournoi est déjà utilisée, réessayez.",
  INVALID_REASON: "Le motif est invalide.",
  INVALID_SETTINGS: "Réglages du tournoi invalides.",
  STORED_SETTINGS_INVALID:
    "Les réglages enregistrés de ce tournoi sont illisibles : enregistrement refusé pour ne pas les écraser. Contactez l'administrateur.",
  // Ateliers, catégories
  ACTIVITY_NOT_AVAILABLE: "Cette activité n'est pas disponible pour ce tournoi.",
  ACTIVITY_NAME_TAKEN: "Une activité de ce nom existe déjà pour ce comité.",
  WORKSHOP_NOT_FOUND: "Atelier introuvable pour ce tournoi.",
  INVALID_WORKSHOP: "Atelier invalide.",
  CATEGORY_HAS_TEAMS: "Impossible de supprimer une catégorie qui contient des équipes.",
  CATEGORY_NOT_FOUND: "Catégorie introuvable pour ce tournoi.",
  // Inscriptions
  REGISTRATION_CLOSED: "Les inscriptions sont fermées pour ce tournoi.",
  REGISTRATION_FULL: "Le tournoi est complet.",
  TEAM_NAME_TAKEN: "Ce nom d'équipe est déjà pris dans ce tournoi.",
  PLAYER_COUNT: "Le nombre de joueur·ses ne respecte pas les limites du tournoi.",
  PARENTAL_CONSENT_REQUIRED: "L'autorisation parentale est obligatoire pour les joueur·ses mineur·es.",
  CONSENT_ATTESTATION_REQUIRED:
    "Cochez l'attestation : vous devez détenir l'autorisation écrite du responsable légal de chaque joueur·se mineur·e.",
  IMAGE_CONSENT_REQUIRED: "Le consentement au droit à l'image est obligatoire.",
  TEAM_RENAMED: "Cette équipe a déjà été importée puis renommée.",
  TOO_MANY_TEAMS: "Trop d'équipes dans un même import (200 au maximum).",
  INVALID_PLAYER: "Les informations d'un·e joueur·se sont invalides.",
  INVALID_TEAM: "Les informations de l'équipe sont invalides.",
  AFFILIATION_REQUIRED: "L'affiliation ou la structure est obligatoire pour ce tournoi.",
  IDEMPOTENCY_CONFLICT: "Cette inscription a déjà été envoyée pour un autre tournoi. Rechargez la page.",
  INVALID_REGISTRATION_MODE: "Mode d'inscription invalide.",
  RATE_LIMITED: "Trop de tentatives, réessayez dans quelques minutes.",
  ANONYMOUS_SESSION_REQUIRED: "Session expirée : rechargez la page et réessayez.",
  // Joueur·ses seul·es
  FREE_AGENT_UNAVAILABLE:
    "Un·e joueur·se n'est plus disponible (déjà placé·e dans une équipe ou retiré·e). Rechargez la page.",
  INVALID_GROUP: "La composition est invalide : vérifiez les groupes (catégorie, joueur·ses).",
  // Accès staff
  INVALID_TOKEN: "Ce lien d'accès n'est plus valable. Demandez-en un nouveau à l'organisateur.",
  APP_URL_MISSING: "L'adresse de l'application (APP_URL) n'est pas configurée : impossible de créer un lien d'accès.",
  INVALID_TOKEN_HASH: "Lien d'accès invalide.",
  INVALID_TOKEN_ID: "Lien d'accès invalide.",
  INVALID_TOKEN_CIPHERTEXT: "Lien d'accès invalide.",
  INVALID_EXPIRY: "La date d'expiration est invalide.",
  INVALID_ROLE: "Rôle invalide.",
  INVALID_LABEL: "Le libellé est invalide.",
  INVALID_DISPLAY_NAME: "Le prénom affiché est invalide.",
};

export const TOURNAMENT_GENERIC_ERROR = "Une erreur est survenue, réessayez.";

export function tournamentErrorMessage(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : TOURNAMENT_GENERIC_ERROR;
}

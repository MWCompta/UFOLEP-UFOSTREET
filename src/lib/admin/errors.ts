const MESSAGES: Record<string, string> = {
  LAST_ARCHITECT: "Impossible de retirer le dernier architecte de la plateforme.",
  CANNOT_MODIFY_OWN_ROLES: "Vous ne pouvez pas modifier vos propres rôles.",
  REQUEST_ALREADY_DECIDED: "Cette demande a déjà été traitée.",
  CANNOT_DECIDE_OWN_REQUEST: "Vous ne pouvez pas traiter votre propre demande.",
  FORBIDDEN: "Action non autorisée.",
  TEXT_TOO_LONG: "Texte trop long.",
  COMMITTEE_NOT_FOUND: "Comité introuvable ou inactif.",
  INVALID_TARGET: "Ce compte ne peut pas recevoir ce rôle.",
  LOGO_INVALID: "Logo invalide : PNG, JPEG ou WebP, 1 Mo maximum.",
  LOGO_UPLOAD: "Envoi du logo impossible, réessayez.",
  HERO_INVALID: "Photo invalide : PNG, JPEG ou WebP, 1 Mo maximum.",
  HERO_LIMIT: "6 photos d'accueil au maximum : retirez-en une avant d'en ajouter.",
  HERO_UPLOAD: "Enregistrement de la photo impossible, réessayez.",
  INVALID_FORM: "Formulaire invalide : vérifiez les champs.",
};

export const ADMIN_GENERIC_ERROR = "Une erreur est survenue, réessayez.";

export function adminErrorMessage(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : ADMIN_GENERIC_ERROR;
}

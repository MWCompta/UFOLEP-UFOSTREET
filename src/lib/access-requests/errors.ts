const MESSAGES: Record<string, string> = {
  EMAIL_NOT_CONFIRMED: "Confirmez d'abord votre adresse e-mail (lien reçu par e-mail).",
  REQUEST_ALREADY_PENDING: "Une demande est déjà en cours d'examen.",
  ALREADY_GRANTED: "Vous êtes déjà chargé·e de tournoi pour ce comité.",
  INVALID_FUNCTION_TITLE: "Indiquez votre fonction (120 caractères maximum).",
  COMMITTEE_NOT_FOUND: "Comité introuvable ou inactif.",
  TEXT_TOO_LONG: "Votre message est trop long (2000 caractères maximum).",
};

export const GENERIC_ERROR = "Une erreur est survenue, réessayez.";

export function accessRequestErrorMessage(code: string): string {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : GENERIC_ERROR;
}

/** Extrait le code métier (message d'une erreur P0001) d'une erreur Supabase. */
export function rpcErrorCode(error: { code?: string; message?: string } | null | undefined): string {
  if (!error || error.code !== "P0001") return "";
  return (error.message ?? "").trim();
}

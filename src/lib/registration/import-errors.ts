import type { ZodError } from "zod";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

const FIELD_LABELS: Record<string, string> = {
  name: "nom de l'équipe",
  categoryId: "catégorie",
  organization: "structure",
  referentName: "nom du ou de la référent·e",
  referentEmail: "e-mail du ou de la référent·e",
  referentPhone: "téléphone du ou de la référent·e",
  lastName: "nom",
  firstName: "prénom",
  birthDate: "date de naissance",
  gender: "genre",
  streetNumber: "numéro de voie",
  street: "voie",
  postalCode: "code postal",
  city: "ville",
  parentalConsent: "autorisation parentale",
  imageConsent: "droit à l'image",
  affiliation: "affiliation",
  licenceNumber: "numéro de licence",
};

/** « Équipe « X » : <message> » */
export function teamError(teamName: string, message: string): string {
  return `Équipe « ${teamName} » : ${message}`;
}

/** Message français pour les problèmes d'un formulaire d'équipe (une phrase, au plus 3 problèmes). */
export function describeFormIssues(error: ZodError): string {
  const parts = new Set<string>();
  for (const issue of error.issues) {
    const [scope, a, b] = issue.path;
    if (scope === "players" && typeof a === "number" && typeof b === "string") {
      parts.add(`joueur·se ${a + 1} (${FIELD_LABELS[b] ?? b}) invalide`);
    } else if (scope === "players" && issue.path.length === 1) {
      parts.add("nombre de joueur·ses hors des limites du tournoi");
    } else if (scope === "team" && typeof a === "string") {
      parts.add(`${FIELD_LABELS[a] ?? a} invalide`);
    } else {
      parts.add("informations invalides");
    }
  }
  const list = [...parts];
  return list.slice(0, 3).join(" ; ") + (list.length > 3 ? " ; …" : "");
}

/** Erreur « CODE|nom de l'équipe » renvoyée par import_teams → message français. */
export function importRpcError(message: string, detail?: string | null): string {
  const sep = message.indexOf("|");
  if (sep === -1) return tournamentErrorMessage(message.trim());
  const code = message.slice(0, sep).trim();
  const name = message.slice(sep + 1).trim();
  const current = (detail ?? "").trim();
  // Équipe déjà importée puis renommée : le détail porte son nom actuel.
  const text =
    code === "TEAM_RENAMED" && current !== ""
      ? `déjà importée puis renommée en « ${current} »`
      : tournamentErrorMessage(code);
  return name === "" ? text : teamError(name, text);
}

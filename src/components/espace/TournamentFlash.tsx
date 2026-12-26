import { tournamentErrorMessage } from "@/lib/tournaments/errors";

/** Encadrés de message de l'espace chargé : erreur (bord rouge), succès (jaune), information (bord noir). */
export const NOTICE = {
  alert: "border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm font-semibold text-text",
  ok: "border-2 border-primary bg-secondary px-4 py-3 text-sm font-semibold text-on-secondary",
  info: "border-2 border-l-8 border-primary border-l-secondary bg-background px-4 py-3 text-sm text-text",
} as const;

/** Messages de retour d'action de l'espace chargé (paramètres d'URL `erreur` et `ok`). */
export function TournamentFlash({ erreur, ok }: { erreur?: string; ok?: string }) {
  if (erreur) {
    return (
      <p role="alert" className={NOTICE.alert}>
        {tournamentErrorMessage(erreur)}
      </p>
    );
  }
  if (ok) {
    return (
      <p role="status" className={NOTICE.ok}>
        Modification enregistrée.
      </p>
    );
  }
  return null;
}

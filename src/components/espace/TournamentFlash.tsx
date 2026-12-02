import { tournamentErrorMessage } from "@/lib/tournaments/errors";

/** Messages de retour d'action de l'espace chargé (paramètres d'URL `erreur` et `ok`). */
export function TournamentFlash({ erreur, ok }: { erreur?: string; ok?: string }) {
  if (erreur) {
    return (
      <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
        {tournamentErrorMessage(erreur)}
      </p>
    );
  }
  if (ok) {
    return (
      <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
        Modification enregistrée.
      </p>
    );
  }
  return null;
}

import { NOTICE } from "@/components/ui/Notice";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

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

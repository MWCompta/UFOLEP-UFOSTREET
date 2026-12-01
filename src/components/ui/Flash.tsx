import { adminErrorMessage } from "@/lib/admin/errors";

/** Messages de retour d'action (paramètres d'URL `erreur` et `ok`). */
export function Flash({ erreur, ok }: { erreur?: string; ok?: string }) {
  if (erreur) {
    return (
      <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
        {adminErrorMessage(erreur)}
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

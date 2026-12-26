import { adminErrorMessage } from "@/lib/admin/errors";

const BOX = "flex items-start gap-3 border-2 border-primary px-4 pt-3 pb-2.5 font-heading text-xl leading-tight tracking-wide";

/** Messages de retour d'action (paramètres d'URL `erreur` et `ok`) : erreur en rouge, succès en jaune, lettrage Bebas. */
export function Flash({ erreur, ok }: { erreur?: string; ok?: string }) {
  if (erreur) {
    return (
      <p role="alert" className={`${BOX} bg-accent text-white sticker`}>
        <span aria-hidden="true">!</span>
        {adminErrorMessage(erreur)}
      </p>
    );
  }
  if (ok) {
    return (
      <p role="status" className={`${BOX} bg-secondary text-on-secondary sticker`}>
        <span aria-hidden="true">✓</span>
        Modification enregistrée.
      </p>
    );
  }
  return null;
}

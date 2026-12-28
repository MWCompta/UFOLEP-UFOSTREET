import { PrivacyLink } from "./PrivacyLink";

/** Mention sous le champ prénom de l'activation d'un accès staff. */
export function StaffPrivacyNote() {
  return (
    <p className="text-xs text-muted">
      Votre prénom est enregistré dans le journal des actions du tournoi. Voir la page <PrivacyLink />.
    </p>
  );
}

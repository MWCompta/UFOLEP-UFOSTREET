"use client";

import { useCallback, useState, type ComponentProps } from "react";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { ClosedCorrection } from "./ClosedCorrection";
import { NationalQualification } from "./NationalQualification";

type Props = {
  /**
   * Qualification nationale ; null si ses lectures ont échoué (message affiché à la place) ; absente si
   * les catégories sont illisibles (l'onglet le signale déjà) ou si le tournoi n'est pas qualifiant.
   */
  qualification?: Omit<ComponentProps<typeof NationalQualification>, "version"> | null;
  /** Correction après la fin ; null pour un tournoi archivé (aucune correction). */
  correction: Omit<ComponentProps<typeof ClosedCorrection>, "onCorrected"> | null;
};

/**
 * Qualification nationale et correction de l'onglet « Résultats » : chaque correction enregistrée fait
 * recalculer les propositions de qualification (classement changé).
 */
export function ClosureTools({ qualification, correction }: Props) {
  const [version, setVersion] = useState(0);
  const corrected = useCallback(() => setVersion((v) => v + 1), []);
  return (
    <>
      {qualification ? (
        <NationalQualification {...qualification} version={version} />
      ) : (
        qualification === null && (
          // Décisions ou équipes illisibles : aucune qualification (propositions et confirmations fausses).
          <p role="alert" className={NOTICE.alert}>
            La qualification nationale ne peut pas être chargée pour le moment. Réessayez plus tard.
          </p>
        )
      )}
      {correction && <ClosedCorrection {...correction} onCorrected={corrected} />}
    </>
  );
}

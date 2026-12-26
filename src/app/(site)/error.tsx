"use client"; // Les pages d'erreur sont des composants client.

import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Erreur dans une page générale : affichée dans l'habillage commun (bandeau, en-tête, bas de page). */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}

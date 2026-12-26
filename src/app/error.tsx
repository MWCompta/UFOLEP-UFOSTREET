"use client"; // Les pages d'erreur sont des composants client.

import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** Erreur au-dessus des mises en page des groupes (pages de tournoi comprises) : page autonome. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} standalone />;
}

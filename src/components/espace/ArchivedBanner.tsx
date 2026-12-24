"use client";

import { useSelectedLayoutSegment } from "next/navigation";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

/** Onglets qui affichent déjà leur propre avis « archivé » (affiché une seule fois). */
const OWN_NOTICE = new Set(["infos", "resultats"]);

/** Avis « tournoi archivé », commun à tous les onglets de l'espace tournoi. */
export function ArchivedBanner() {
  const segment = useSelectedLayoutSegment();
  if (segment !== null && OWN_NOTICE.has(segment)) return null;
  return (
    <div className="print:hidden">
      <ArchivedNotice />
    </div>
  );
}

export function ArchivedNotice() {
  return (
    <p role="status" className="rounded border border-muted bg-surface p-3 text-sm">
      {tournamentErrorMessage("ARCHIVED")}
    </p>
  );
}

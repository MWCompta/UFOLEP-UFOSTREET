"use client";

import Link from "next/link";
import { useFinals } from "@/components/finals/useFinals";
import { finalsState } from "@/lib/finals/views";

/**
 * Lien « Phase finale » de la page du tournoi, affiché dès qu'une catégorie est qualifiée (lecture dans le
 * navigateur, toutes les 60 s : le lien n'a pas besoin de la fraîcheur des pages de résultats).
 */
export function FinalsLink({ slug, className, listItem = false }: { slug: string; className: string; listItem?: boolean }) {
  const finals = useFinals(slug, { intervalMs: 60_000 });
  if (!finals?.categories.some((c) => finalsState(c) !== "none")) return null;
  const link = (
    <Link href={`/t/${slug}/finale`} className={className}>
      Phase finale
    </Link>
  );
  // Dans une liste de liens : l'élément de liste n'existe que si le lien est affiché.
  return listItem ? <li>{link}</li> : link;
}

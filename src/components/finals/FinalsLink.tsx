"use client";

import Link from "next/link";
import { useFinals } from "@/components/finals/useFinals";
import { finalsState } from "@/lib/finals/views";

/** Lien « Phase finale » de la page du tournoi, affiché dès qu'une catégorie est qualifiée (lecture dans le navigateur). */
export function FinalsLink({ slug, className }: { slug: string; className: string }) {
  const finals = useFinals(slug);
  if (!finals?.categories.some((c) => finalsState(c) !== "none")) return null;
  return (
    <Link href={`/t/${slug}/finale`} className={className}>
      Phase finale
    </Link>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isClosed, type TournamentStatus } from "@/domain/tournament/status";

const TABS = [
  ["infos", "Infos"],
  ["categories", "Catégories"],
  ["ateliers", "Ateliers"],
  ["format", "Format"],
  ["inscriptions", "Inscriptions"],
  ["equipes", "Équipes"],
  ["planning", "Planning"],
  ["plan", "Plan du site"],
  ["staff", "Staff"],
] as const;

/** Onglet « Résultats » : tournoi terminé ou archivé seulement. */
const RESULTS_TAB = ["resultats", "Résultats"] as const;
/** Onglet « Statistiques » : tout statut sauf brouillon. */
const STATS_TAB = ["statistiques", "Statistiques"] as const;

export function TournamentTabs({ tournamentId, status }: { tournamentId: string; status: TournamentStatus }) {
  const pathname = usePathname();
  const base = `/espace/tournois/${tournamentId}`;
  const tabs = [...(isClosed(status) ? [RESULTS_TAB] : []), ...TABS, ...(status !== "draft" ? [STATS_TAB] : [])];
  return (
    <nav aria-label="Sections du tournoi" className="overflow-x-auto border-b border-muted">
      <ul className="flex gap-1 whitespace-nowrap">
        {tabs.map(([slug, label]) => {
          const href = `${base}/${slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={slug}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`inline-block px-3 py-2 text-sm ${
                  active ? "border-b-2 border-primary font-semibold text-primary" : "text-text"
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

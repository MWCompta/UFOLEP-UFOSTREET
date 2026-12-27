"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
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

/** Onglets visés par le parcours « premier tournoi » du didacticiel (attribut `data-tour`). */
const TOUR_TARGETS: Record<string, string> = { planning: "onglet-planning", staff: "onglet-staff" };

/** Segments d'adresse de tous les onglets (sections de la page Aide de même id). */
export const TAB_SLUGS: readonly string[] = [RESULTS_TAB, ...TABS, STATS_TAB].map(([slug]) => slug);

/** Onglets sur la bande noire du haut de page : actif en bloc jaune (`aria-current="page"`). */
export function TournamentTabs({ tournamentId, status }: { tournamentId: string; status: TournamentStatus }) {
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  // Écran étroit (onglets sur une ligne qui défile) : l'onglet actif reste visible.
  useEffect(() => {
    // Défilement horizontal de la barre seule : la page ne bouge pas (restauration du défilement, ancres).
    const nav = navRef.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !tab) return;
    const left = tab.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft;
    if (left < nav.scrollLeft) nav.scrollLeft = left;
    else if (left + tab.offsetWidth > nav.scrollLeft + nav.clientWidth)
      nav.scrollLeft = left + tab.offsetWidth - nav.clientWidth;
  }, [pathname]);
  const base = `/espace/tournois/${tournamentId}`;
  const tabs = [...(isClosed(status) ? [RESULTS_TAB] : []), ...TABS, ...(status !== "draft" ? [STATS_TAB] : [])];
  const activeSlug = tabs.find(([slug]) => pathname === `${base}/${slug}` || pathname.startsWith(`${base}/${slug}/`))?.[0];
  return (
    <nav ref={navRef} aria-label="Sections du tournoi" data-tour="onglets" className="overflow-x-auto border-t border-white/20">
      <ul className="flex gap-0.5 whitespace-nowrap sm:flex-wrap">
        {tabs.map(([slug, label]) => {
          const href = `${base}/${slug}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <li key={slug}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                data-tour={TOUR_TARGETS[slug]}
                className={`flex min-h-11 items-center px-3.5 pt-2.5 pb-1.5 font-heading text-xl leading-none tracking-wide focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-accent ${
                  active ? "bg-secondary text-on-secondary" : "text-on-primary hover:bg-white/10"
                }`}
              >
                {label}
              </Link>
            </li>
          );
        })}
        {/* Aide de l'onglet ouvert : discret, à droite de la barre (dernier élément). */}
        <li className="sm:ml-auto">
          <Link
            href={activeSlug ? `/espace/aide#${activeSlug}` : "/espace/aide"}
            className="flex min-h-11 items-center gap-1.5 px-3.5 pt-2.5 pb-1.5 font-heading text-xl leading-none tracking-wide text-secondary hover:bg-white/10 focus-visible:outline-4 focus-visible:-outline-offset-4 focus-visible:outline-accent"
          >
            <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full border-2 border-current pt-0.5 font-body text-xs font-bold">
              ?
            </span>
            Aide
          </Link>
        </li>
      </ul>
    </nav>
  );
}

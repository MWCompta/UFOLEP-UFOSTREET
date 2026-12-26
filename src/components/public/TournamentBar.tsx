import Link from "next/link";
import { BRAND } from "@/lib/brand/assets";
import { loadPublicNav } from "@/lib/schedule/public-load";
import { TournamentNav, type TournamentSection } from "./TournamentNav";

/**
 * Haut des sous-pages publiques d'un tournoi : bande noire (logo UFOSTREET, retour au tournoi) et
 * rubriques sur la bande jaune. Nom fourni par la page ; planning et plan lus sans jamais répondre 404
 * (`loadPublicNav`, lecture partagée avec la page) : en cas d'erreur, rubriques réduites.
 */
export async function TournamentBar({ slug, name, current }: { slug: string; name: string; current: TournamentSection | null }) {
  const { schedule, planImageUrl } = await loadPublicNav(slug);
  return (
    <>
      <div className="bg-wall text-on-primary print:hidden">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.ufostreet.white} alt="UFOSTREET" className="h-9 w-auto" />
          <Link
            href={`/t/${slug}`}
            className="flex min-h-11 min-w-0 items-center font-heading text-2xl leading-none break-words text-secondary hover:underline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span aria-hidden="true">←&nbsp;</span>
            {name}
          </Link>
        </div>
      </div>
      <TournamentNav slug={slug} current={current} published={schedule !== null} hasPlan={planImageUrl !== null} />
    </>
  );
}

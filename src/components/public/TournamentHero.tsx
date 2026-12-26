import Link from "next/link";
import { buttonClass } from "@/components/ui/Button";
import { StatusTag } from "@/components/ui/StatusTag";
import { isClosed } from "@/domain/tournament/status";
import { BRAND } from "@/lib/brand/assets";
import type { TournamentRow } from "@/lib/tournaments/access";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { PosterFigure } from "./PosterFigure";

type HeroTournament = Pick<TournamentRow, "name" | "slug" | "location" | "description" | "starts_on" | "ends_on" | "status">;

/**
 * Haut de la page publique d'un tournoi (maquette « Page publique ») : mur noir, logo UFOSTREET, nom
 * en très grand, date et lieu en étiquettes inclinées, description, « Inscrire mon équipe » (inscriptions
 * ouvertes) et nombre d'équipes, affiche penchée cliquable et lien vers le PDF.
 */
export function TournamentHero({
  tournament: t,
  posterUrl,
  posterPdfUrl,
  teamCount,
  registrationOpen,
}: {
  tournament: HeroTournament;
  posterUrl: string | null;
  posterPdfUrl: string | null;
  teamCount: number;
  registrationOpen: boolean;
}) {
  const closed = isClosed(t.status);
  return (
    <section aria-labelledby="tournoi-titre" className="bg-wall text-on-primary">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 pt-8 pb-10 md:flex-row md:items-center md:gap-14 md:pt-12 md:pb-14">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={BRAND.ufostreet.white} alt="UFOSTREET" className="h-20 w-auto self-start sm:h-[120px]" />
          <h1
            id="tournoi-titre"
            className={`font-heading leading-[0.88] font-normal break-words ${
              t.name.length <= 40 ? "text-6xl sm:text-[88px]" : "text-5xl sm:text-6xl"
            }`}
          >
            {t.name}
          </h1>
          <div className="flex flex-wrap gap-3">
            <span className="tag-tilt bg-secondary px-3.5 pt-1 pb-0.5 font-heading text-2xl leading-none text-on-secondary">
              {publicPeriod(t.starts_on, t.ends_on)}
            </span>
            {t.location && (
              <span className="rotate-1 bg-background px-3.5 pt-1 pb-0.5 font-heading text-2xl leading-none break-words text-text">
                {t.location}
              </span>
            )}
            {/* Sur le mur noir : bord blanc, sinon « Terminé » (noir sur noir) disparaît. */}
            {closed && <StatusTag status={t.status} className="border-on-primary!" />}
          </div>
          {t.description && <p className="max-w-[620px] text-lg leading-relaxed whitespace-pre-line text-on-primary/85">{t.description}</p>}
          <div className="mt-1.5 flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-center">
            {registrationOpen ? (
              <Link
                href={`/t/${t.slug}/inscription`}
                className={`${buttonClass("primary", "lg")} self-start shadow-[5px_5px_0_var(--color-accent)]!`}
              >
                Inscrire mon équipe
              </Link>
            ) : (
              !closed && (
                <p role="status" className="self-start border-2 border-on-primary/60 px-3 py-2 text-sm">
                  Les inscriptions ne sont pas ouvertes pour ce tournoi.
                </p>
              )
            )}
            <p className="flex items-baseline gap-2 text-sm text-on-primary/85">
              <strong className="font-heading text-3xl leading-none font-normal text-secondary">{teamCount}</strong>
              <span>
                équipe{teamCount > 1 ? "s" : ""} confirmée{teamCount > 1 ? "s" : ""}
              </span>
            </p>
          </div>
        </div>
        <PosterFigure posterUrl={posterUrl} posterPdfUrl={posterPdfUrl} name={t.name} />
      </div>
    </section>
  );
}

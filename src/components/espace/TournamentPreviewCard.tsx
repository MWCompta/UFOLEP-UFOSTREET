import { TournamentWall, tournamentPeriod } from "@/components/espace/TournamentWall";

/**
 * Aperçu, pendant la création, de la carte du tournoi dans « Mes tournois » : même mur (date, affiche
 * ou logo UFOSTREET), nom, dates et lieu. Mis à jour en direct par le formulaire.
 */
export function TournamentPreviewCard({
  name,
  startsOn,
  endsOn,
  location,
  posterUrl,
}: {
  name: string;
  startsOn: string;
  endsOn: string;
  location: string;
  posterUrl: string | null;
}) {
  const title = name.trim();
  const details = [tournamentPeriod(startsOn, endsOn), location.trim()].filter(Boolean).join(" · ");
  return (
    <article aria-label="Aperçu de la carte du tournoi" className="panel flex min-w-0 flex-col">
      <TournamentWall startsOn={startsOn} posterUrl={posterUrl} posterAlt="Aperçu de l'affiche" />
      <div className="flex flex-col gap-1.5 px-4 pt-4 pb-5">
        <p className={`font-heading text-3xl leading-none break-words ${title ? "" : "text-muted"}`}>
          {title || "Nom du tournoi"}
        </p>
        <p className="text-sm text-muted">{details || "Dates et lieu à venir"}</p>
      </div>
    </article>
  );
}

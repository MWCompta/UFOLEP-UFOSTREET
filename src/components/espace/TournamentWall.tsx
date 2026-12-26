import { StructureImage } from "@/components/theme/StructureImage";
import { BRAND } from "@/lib/brand/assets";

const dayFr = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", timeZone: "UTC" });
const monthFr = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const dateFr = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime());

/** « 23/04/2027 » ou « 23/04/2027 – 24/04/2027 » ; vide si le début manque ou est invalide. */
export function tournamentPeriod(startsOn: string, endsOn: string): string {
  if (!isIsoDate(startsOn)) return "";
  if (!isIsoDate(endsOn) || endsOn === startsOn) return dateFr.format(utc(startsOn));
  return `${dateFr.format(utc(startsOn))} – ${dateFr.format(utc(endsOn))}`;
}

/**
 * Haut des cartes de tournoi : mur noir, date en grand, affiche penchée ou logo UFOSTREET.
 * Affiche introuvable : retirée, le mur et la date restent. Date absente (aperçu) : « -- ».
 */
export function TournamentWall({ startsOn, posterUrl, posterAlt }: { startsOn: string; posterUrl: string | null; posterAlt: string }) {
  const valid = isIsoDate(startsOn);
  return (
    <div className="bg-wall relative flex h-36 items-end overflow-hidden px-3.5 py-3">
      {posterUrl ? (
        <StructureImage
          key={posterUrl}
          src={posterUrl}
          alt={posterAlt}
          className="absolute top-3 right-3.5 h-32 w-24 rotate-3 border-2 border-white object-cover"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={BRAND.ufostreet.white} alt="" className="absolute top-5 right-3.5 h-16 w-auto max-w-[45%] object-contain opacity-90" />
      )}
      <p className="relative flex max-w-[60%] flex-col gap-0.5 font-heading leading-none">
        <span className="text-5xl text-secondary">{valid ? dayFr.format(utc(startsOn)) : "--"}</span>
        <span className="text-xl text-on-primary">{valid ? monthFr.format(utc(startsOn)) : "Date à choisir"}</span>
      </p>
    </div>
  );
}

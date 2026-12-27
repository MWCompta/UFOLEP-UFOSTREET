import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import type { Workshop } from "./ChallengeCard";
import { TeamBadges } from "./TeamBadges";
import { TrophyStrip } from "./TrophyStrip";

/**
 * Décoration d'une ligne de classement (spec module 8 § 4, § 7, § 8) : pendant le tournoi, badges puis
 * nombre de défis réussis ; après la clôture, trophées enregistrés puis badges en petit groupe. Chaque
 * groupe tient sur une ligne ; sur un écran étroit, le second passe sous le premier. Les lectures sont
 * faites une fois par la page (`useGamification`) et passées ici.
 */
export function RowDecoration({
  teamId,
  state,
  data,
  workshops = [],
  size = "list",
}: {
  teamId: string;
  state: GamificationState | null;
  data: PublicGamification | null;
  /** Libellés des ateliers, pour nommer une Meilleure attaque. */
  workshops?: Workshop[];
  /** `screen` : écran géant, nombre de défis réussis lisible de loin (badges et trophées restent à 18 px). */
  size?: "list" | "screen";
}) {
  const previous = data?.badges.find((b) => b.teamId === teamId)?.previous ?? [];
  const trophies = data?.trophies?.teams.filter((t) => t.teamId === teamId) ?? [];
  // Tournoi clos : seuls les trophées enregistrés comptent, pas l'état recalculé.
  const won = data?.trophies ? 0 : (state?.teams[teamId]?.filter((c) => c.state === "won").length ?? 0);
  if (previous.length === 0 && trophies.length === 0 && won === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-normal">
      <TrophyStrip teamTrophies={trophies} size="list" workshops={workshops} />
      <TeamBadges previous={previous} size="list" />
      {won > 0 && (
        <span
          role="img"
          aria-label={`${won} ${won > 1 ? "défis réussis" : "défi réussi"}`}
          className={`${size === "screen" ? "text-[28px] leading-none" : "text-sm"} font-semibold whitespace-nowrap`}
        >
          ⬢ {won}
        </span>
      )}
    </span>
  );
}

import { TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { TeamChallengeCode } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { challengeName, type Workshop } from "./ChallengeCard";
import { ChallengeShield } from "./ChallengeShield";

type Rarity = NonNullable<PublicGamification["trophies"]>["rarity"];

/** « n % des équipes … » : entier, au moins 1 % ; vide sans équipe dans le périmètre. */
export function rarityLabel(count: number, teams: number, scope: Rarity["scope"]): string {
  if (teams <= 0) return "";
  const percent = Math.max(1, Math.round((count / teams) * 100));
  return `${percent} % des équipes ${scope === "season" ? "de la saison" : "du tournoi"}`;
}

/** Trophées montrés en liste, et ceux résumés par « +n ». */
export function trophyOverflow(n: number, max = 3): { shown: number; more: number } {
  const shown = Math.min(n, max);
  return { shown, more: n - shown };
}

const order = (code: TeamChallengeCode) => TEAM_CHALLENGES.findIndex((c) => c.code === code);

/**
 * Trophées d'une équipe après la clôture (spec module 8 § 8) : en liste, au plus 3 petits écussons
 * puis « +n » ; sur la page de l'équipe, en grand avec leur nom et leur rareté.
 */
export function TrophyStrip({
  teamTrophies,
  rarity,
  size,
  workshops,
}: {
  teamTrophies: { code: TeamChallengeCode; workshopId: string | null }[];
  rarity?: Rarity;
  size: "list" | "page";
  workshops: Workshop[];
}) {
  if (teamTrophies.length === 0) return null;
  const trophies = [...teamTrophies].sort((a, b) => order(a.code) - order(b.code));
  const key = (t: (typeof trophies)[number]) => `${t.code}-${t.workshopId ?? ""}`;

  if (size === "list") {
    const { shown, more } = trophyOverflow(trophies.length);
    return (
      <span className="inline-flex flex-nowrap items-center gap-0.5 align-middle">
        {trophies.slice(0, shown).map((t) => (
          <ChallengeShield key={key(t)} code={t.code} state="won" size={18} name={challengeName(t, workshops)} />
        ))}
        {more > 0 && (
          <span className="text-sm font-semibold">
            <span aria-hidden="true">+{more}</span>
            <span className="sr-only">
              et {more} {more > 1 ? "autres trophées" : "autre trophée"}
            </span>
          </span>
        )}
      </span>
    );
  }

  return (
    <ul className="flex min-w-0 flex-wrap gap-4">
      {trophies.map((t) => {
        const name = challengeName(t, workshops);
        const share = rarity ? rarityLabel(rarity.counts[t.code] ?? 0, rarity.teams, rarity.scope) : "";
        return (
          <li key={key(t)} className="flex w-32 min-w-0 flex-col items-center gap-1 text-center">
            <ChallengeShield code={t.code} state="won" size={48} name={name} />
            <span className="font-heading text-lg leading-none tracking-wide break-words">{name}</span>
            {share && <span className="text-sm text-muted">{share}</span>}
          </li>
        );
      })}
    </ul>
  );
}

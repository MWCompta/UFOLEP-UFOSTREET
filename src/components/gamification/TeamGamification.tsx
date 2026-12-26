"use client";

import { ChallengeCard } from "./ChallengeCard";
import { TeamBadges } from "./TeamBadges";
import { TrophyStrip } from "./TrophyStrip";
import { useGamification } from "./useGamification";

/**
 * Badges, défis et trophées d'une équipe (spec module 8 § 7, § 8), sur sa page publique et sur sa fiche
 * côté chargé (mêmes lectures publiques, sous un `LiveProvider`). Pendant le tournoi : badges puis carte
 * de défis ; après la clôture : trophées enregistrés avec leur rareté, puis badges. Rien tant que les
 * lectures manquent.
 */
export function TeamGamification({
  slug,
  teamId,
  heading: Heading = "h2",
}: {
  slug: string;
  teamId: string;
  /** Niveau des titres, selon la page qui l'accueille. */
  heading?: "h2" | "h3";
}) {
  const { state, data, workshops } = useGamification(slug);
  const previous = data?.badges.find((b) => b.teamId === teamId)?.previous ?? [];
  const badges = <TeamBadges previous={previous} size="page" />;

  if (data?.trophies) {
    const trophies = data.trophies.teams.filter((t) => t.teamId === teamId);
    if (trophies.length === 0 && previous.length === 0) return null;
    return (
      <div className="flex min-w-0 flex-col gap-3">
        {trophies.length > 0 && (
          <section className="flex min-w-0 flex-col gap-2">
            <Heading className="font-heading text-2xl leading-none">Trophées</Heading>
            <TrophyStrip teamTrophies={trophies} rarity={data.trophies.rarity} size="page" workshops={workshops} />
          </section>
        )}
        {badges}
      </div>
    );
  }

  const challenges = state?.teams[teamId] ?? [];
  if (challenges.length === 0 && previous.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {badges}
      {challenges.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <Heading className="font-heading text-2xl leading-none">Défis</Heading>
          <ChallengeCard challenges={challenges} workshops={workshops} />
        </section>
      )}
    </div>
  );
}

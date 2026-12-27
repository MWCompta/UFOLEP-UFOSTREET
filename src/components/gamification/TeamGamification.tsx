"use client";

import type { ReactNode } from "react";
import { useLive } from "@/components/live/LiveProvider";
import type { PublicResults } from "@/lib/results/schemas";
import { ChallengeCard } from "./ChallengeCard";
import { TeamBadges } from "./TeamBadges";
import { TeamCardDownload, type TeamCardInfo } from "./TeamCardDownload";
import { TrophyStrip } from "./TrophyStrip";
import { useGamification } from "./useGamification";

/**
 * Badges, défis et trophées d'une équipe (spec module 8 § 7, § 8), sur sa page publique et sur sa fiche
 * côté chargé. Pendant le tournoi : badges, `children`, puis carte de défis ; après la clôture :
 * trophées enregistrés avec leur rareté, badges, puis `children`. Résultats déjà lus par l'appelant ;
 * déroulé du `LiveProvider` de la page, s'il y en a un.
 */
export function TeamGamification({
  slug,
  teamId,
  results,
  heading: Heading = "h2",
  card,
  children,
}: {
  slug: string;
  teamId: string;
  results: PublicResults | null;
  /** Niveau des titres, selon la page qui l'accueille. */
  heading?: "h2" | "h3";
  /** Carte d'équipe à télécharger (page publique seulement). */
  card?: TeamCardInfo;
  children?: ReactNode;
}) {
  const { live } = useLive();
  const { state, data, workshops } = useGamification(slug, { results, live });
  const previous = data?.badges.find((b) => b.teamId === teamId)?.previous ?? [];
  const trophies = data?.trophies?.teams.filter((t) => t.teamId === teamId) ?? [];
  // Tournoi clos : plus de carte de défis.
  const challenges = data?.trophies ? [] : (state?.teams[teamId] ?? []);
  return (
    <>
      {data?.trophies && trophies.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <Heading className="font-heading text-2xl leading-none">Trophées</Heading>
          <TrophyStrip teamTrophies={trophies} rarity={data.trophies.rarity} size="page" workshops={workshops} />
        </section>
      )}
      <TeamBadges previous={previous} size="page" />
      {children}
      {challenges.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <Heading className="font-heading text-2xl leading-none">Défis</Heading>
          <ChallengeCard challenges={challenges} workshops={workshops} />
        </section>
      )}
      {/* Lecture en erreur, ou ni défis ni trophées : pas de carte, l'image enregistrée serait incomplète. */}
      {card && (
        <TeamCardDownload
          slug={slug}
          teamId={teamId}
          card={card}
          state={state}
          data={data}
          workshops={workshops}
          disabled={!data || (!state && !data.trophies)}
        />
      )}
    </>
  );
}

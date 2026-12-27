"use client";

import type { ReactNode } from "react";
import { RecentResults } from "@/components/results/RecentResults";
import { useLiveResults } from "@/components/results/useLiveResults";
import type { RecentResultsLabels } from "@/lib/results/recent-labels";
import type { TeamCardInfo } from "./TeamCardDownload";
import { TeamGamification } from "./TeamGamification";

/**
 * Page publique d'une équipe : une seule lecture des résultats, partagée par les défis et les derniers
 * résultats. `children` (bandeau, prochaine station) se place au-dessus de la carte de défis.
 */
export function TeamLive({
  slug,
  teamId,
  labels,
  card,
  children,
}: {
  slug: string;
  teamId: string;
  labels: RecentResultsLabels;
  card: TeamCardInfo;
  children: ReactNode;
}) {
  const read = useLiveResults(slug);
  return (
    <>
      <TeamGamification slug={slug} teamId={teamId} results={read.results} card={card}>
        {children}
      </TeamGamification>
      <RecentResults slug={slug} focus={{ teamId }} labels={labels} read={read} />
    </>
  );
}

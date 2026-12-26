"use client";

import type { ReactNode } from "react";
import { RecentResults } from "@/components/results/RecentResults";
import { useLiveResults } from "@/components/results/useLiveResults";
import type { RecentResultsLabels } from "@/lib/results/recent-labels";
import { TeamGamification } from "./TeamGamification";

/**
 * Page publique d'une équipe : une seule lecture des résultats, partagée par les défis et les derniers
 * résultats. `children` (bandeau, prochaine station) se place au-dessus de la carte de défis.
 */
export function TeamLive({
  slug,
  teamId,
  labels,
  children,
}: {
  slug: string;
  teamId: string;
  labels: RecentResultsLabels;
  children: ReactNode;
}) {
  const read = useLiveResults(slug);
  return (
    <>
      <TeamGamification slug={slug} teamId={teamId} results={read.results}>
        {children}
      </TeamGamification>
      <RecentResults slug={slug} focus={{ teamId }} labels={labels} read={read} />
    </>
  );
}

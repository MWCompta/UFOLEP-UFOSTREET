"use client";

import { LiveWhen } from "@/components/live/LiveProvider";
import { useLiveResults } from "@/components/results/useLiveResults";
import { isClosed, type TournamentStatus } from "@/domain/tournament/status";
import { TeamGamification } from "./TeamGamification";

type Props = { slug: string; teamId: string; status: TournamentStatus };

/**
 * Fiche équipe côté chargé : mêmes badges, défis et trophées que la page publique. Relecture en direct
 * pendant le tournoi seulement ; avant, une seule lecture ; après la clôture, aucune (trophées
 * enregistrés).
 */
export function StaffTeamGamification({ slug, teamId, status }: Props) {
  return (
    <LiveWhen active={status === "in_progress"} slug={slug}>
      <Read slug={slug} teamId={teamId} status={status} />
    </LiveWhen>
  );
}

function Read({ slug, teamId, status }: Props) {
  const { results } = useLiveResults(isClosed(status) ? null : slug, status === "in_progress" ? 10_000 : null);
  return <TeamGamification slug={slug} teamId={teamId} results={results} heading="h3" />;
}

"use client";

import { useId } from "react";
import { useLive } from "@/components/live/LiveProvider";
import { usePublicRefreshMs } from "@/components/live/RefreshInterval";
import { useLiveResults } from "@/components/results/useLiveResults";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { CollectiveChallenges } from "./CollectiveChallenges";
import { useGamification } from "./useGamification";

/**
 * Défis collectifs et avancement à partir de lectures déjà faites par la page ; après la clôture, états
 * enregistrés (affichés même sans calcul, alors sans barre d'avancement). Rien à montrer : rien.
 */
export function CollectiveSection({
  state,
  data,
}: {
  state: GamificationState | null;
  data: PublicGamification | null;
}) {
  const id = useId();
  const collective = data?.trophies?.collective ?? state?.collective ?? [];
  if (!collective.some((c) => c.state !== "not_offered")) return null;
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h2 id={id} className="font-heading text-2xl leading-none">
        Défis du tournoi
      </h2>
      <CollectiveChallenges collective={collective} progress={state?.progress} />
    </section>
  );
}

/**
 * Défis du tournoi sur sa page publique, avant et pendant le tournoi (spec module 8 § 7). Pendant : en
 * direct (sous un `LiveProvider`) ; avant : une seule lecture des résultats.
 */
export function TournamentChallenges({ slug, inProgress }: { slug: string; inProgress: boolean }) {
  const refreshMs = usePublicRefreshMs();
  const { results } = useLiveResults(slug, inProgress ? refreshMs : null);
  const { live } = useLive();
  const { state, data } = useGamification(slug, { results, live });
  return <CollectiveSection state={state} data={data} />;
}

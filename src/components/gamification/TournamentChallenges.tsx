"use client";

import { useId } from "react";
import type { GamificationState } from "@/domain/gamification/types";
import type { PublicGamification } from "@/lib/gamification/schemas";
import { CollectiveChallenges } from "./CollectiveChallenges";
import { useGamification } from "./useGamification";

/**
 * Défis collectifs et avancement à partir de lectures déjà faites par la page ; après la clôture, états
 * enregistrés. Rien tant que le calcul n'est pas disponible.
 */
export function CollectiveSection({
  state,
  data,
}: {
  state: GamificationState | null;
  data: PublicGamification | null;
}) {
  const id = useId();
  if (!state) return null;
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <h2 id={id} className="font-heading text-2xl leading-none">
        Défis du tournoi
      </h2>
      <CollectiveChallenges collective={data?.trophies?.collective ?? state.collective} progress={state.progress} />
    </section>
  );
}

/** Défis du tournoi sur sa page publique (spec module 8 § 7), sous un `LiveProvider`. */
export function TournamentChallenges({ slug }: { slug: string }) {
  const { state, data } = useGamification(slug);
  return <CollectiveSection state={state} data={data} />;
}

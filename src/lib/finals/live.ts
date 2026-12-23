/**
 * Lecture en direct de `public_finals`, sans React, sur le planificateur commun (`startPolledFeed` :
 * intervalle, signal temps réel, `stale` en cas d'échec ou de réponse illisible).
 * `public_finals` renvoie null quand le tournoi n'est pas publié : état valide « sans tableau ».
 */
import { startPolledFeed, type PolledDocument } from "@/lib/results/polled-feed";
import { publicFinalsSchema, type PublicFinals } from "./schemas";

export type FinalsFeedState = {
  /** Dernière réponse valide (null avant la première, ou tournoi non publié). */
  finals: PublicFinals | null;
  /** La dernière lecture a échoué : données possiblement dépassées. */
  stale: boolean;
  /** Une réponse valide au moins a été lue. */
  loaded: boolean;
};

export function startFinalsFeed(opts: {
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  onState: (state: FinalsFeedState) => void;
  intervalMs: number;
  document: PolledDocument;
  subscribe?: (onSignal: () => void) => () => void;
}): (() => void) & { refresh: () => void } {
  return startPolledFeed<FinalsFeedState>({
    ...opts,
    initial: { finals: null, stale: false, loaded: false },
    read: ({ data, error }) => {
      if (error) return null;
      if (data === null) return { finals: null, stale: false, loaded: true };
      const parsed = publicFinalsSchema.safeParse(data);
      return parsed.success ? { finals: parsed.data, stale: false, loaded: true } : null;
    },
  });
}

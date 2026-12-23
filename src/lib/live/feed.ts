/**
 * Lecture en direct de `public_live`, sans React : même contrat que
 * `startLiveResults` (lecture au démarrage puis toutes les `intervalMs` tant que
 * l'onglet est visible, tour sauté si une lecture est en cours, relecture au
 * retour sur l'onglet, seule la dernière lecture lancée appliquée, dernières
 * données gardées + `stale` en cas d'échec). En plus :
 * - chaque lecture mesure l'écart d'horloge avec le serveur (`offsetMs`) ;
 * - un signal temps réel (`subscribe`) provoque une relecture 1 s après le
 *   premier signal d'une rafale (plusieurs signaux rapprochés : une seule
 *   relecture). Sans signal (canal perdu), la relecture périodique continue ;
 * - `refresh()` (sur la fonction d'arrêt renvoyée) relit tout de suite.
 */
import type { LiveResultsDocument } from "@/lib/results/live";
import { startPolledFeed, SIGNAL_DEBOUNCE_MS } from "@/lib/results/polled-feed";
import { publicLiveSchema, type PublicLive } from "./schemas";
import { serverOffsetMs } from "./server-clock";

export type LiveFeedState = {
  /** Dernière réponse valide (null avant la première). */
  live: PublicLive | null;
  /** Écart (ms) entre l'horloge du serveur et celle du navigateur (dernière mesure valide). */
  offsetMs: number;
  /** La dernière lecture a échoué : données possiblement dépassées. */
  stale: boolean;
  /** Heure locale de la dernière réponse valide. */
  refreshedAt: Date | null;
};

export { SIGNAL_DEBOUNCE_MS };

export function startLiveFeed(opts: {
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  onState: (state: LiveFeedState) => void;
  intervalMs: number;
  document: LiveResultsDocument;
  subscribe?: (onSignal: () => void) => () => void;
}): (() => void) & { refresh: () => void } {
  return startPolledFeed<LiveFeedState>({
    ...opts,
    initial: { live: null, offsetMs: 0, stale: false, refreshedAt: null },
    read: ({ data, error }, { startedAt, endedAt }) => {
      if (error || data == null) return null;
      const parsed = publicLiveSchema.safeParse(data);
      if (!parsed.success) return null;
      return {
        live: parsed.data,
        offsetMs: serverOffsetMs(parsed.data.serverNow, startedAt, endedAt),
        stale: false,
        refreshedAt: new Date(),
      };
    },
  });
}

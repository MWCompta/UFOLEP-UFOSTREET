/**
 * Lecture en direct de `public_results` (pages publiques), sans React : le hook
 * `useLiveResults` la branche sur le client Supabase anonyme du navigateur.
 * Lecture au démarrage, puis toutes les `intervalMs` tant que l'onglet est
 * visible (tour sauté si une lecture est en cours), et au retour sur l'onglet.
 * Seule la réponse de la dernière lecture lancée est appliquée ; une erreur ou
 * une réponse illisible garde les dernières données lues et lève `stale`.
 * `refresh()` (sur la fonction d'arrêt renvoyée) relit tout de suite (signal temps réel).
 */
import { startPolledFeed, type PolledDocument } from "./polled-feed";
import { publicResultsSchema, type PublicResults } from "./schemas";

export type LiveResultsState = {
  /** Dernière réponse valide (null avant la première). */
  results: PublicResults | null;
  /** La dernière lecture a échoué (réseau, erreur, réponse illisible) : données possiblement dépassées. */
  stale: boolean;
  /** Heure de la dernière réponse valide. */
  refreshedAt: Date | null;
};

export type LiveResultsDocument = PolledDocument;

export function startLiveResults(opts: {
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  onState: (state: LiveResultsState) => void;
  intervalMs: number | null;
  document: LiveResultsDocument;
}): (() => void) & { refresh: () => void } {
  return startPolledFeed<LiveResultsState>({
    ...opts,
    initial: { results: null, stale: false, refreshedAt: null },
    read: ({ data, error }) => {
      if (error || data == null) return null;
      const parsed = publicResultsSchema.safeParse(data);
      return parsed.success ? { results: parsed.data, stale: false, refreshedAt: new Date() } : null;
    },
  });
}

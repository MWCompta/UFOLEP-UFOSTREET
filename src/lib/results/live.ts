/**
 * Lecture en direct de `public_results` (pages publiques), sans React : le hook
 * `useLiveResults` la branche sur le client Supabase anonyme du navigateur.
 * Lecture au démarrage, puis toutes les `intervalMs` tant que l'onglet est
 * visible (tour sauté si une lecture est en cours), et au retour sur l'onglet.
 * Seule la réponse de la dernière lecture lancée est appliquée ; une erreur ou
 * une réponse illisible garde les dernières données lues et lève `stale`.
 * `refresh()` (sur la fonction d'arrêt renvoyée) relit tout de suite (signal temps réel).
 */
import { createRequestGate } from "./polling";
import { publicResultsSchema, type PublicResults } from "./schemas";

export type LiveResultsState = {
  /** Dernière réponse valide (null avant la première). */
  results: PublicResults | null;
  /** La dernière lecture a échoué (réseau, erreur, réponse illisible) : données possiblement dépassées. */
  stale: boolean;
  /** Heure de la dernière réponse valide. */
  refreshedAt: Date | null;
};

export type LiveResultsDocument = {
  hidden: boolean;
  addEventListener(type: "visibilitychange", fn: () => void): void;
  removeEventListener(type: "visibilitychange", fn: () => void): void;
};

export function startLiveResults(opts: {
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  onState: (state: LiveResultsState) => void;
  intervalMs: number;
  document: LiveResultsDocument;
}): (() => void) & { refresh: () => void } {
  const { fetch, onState, intervalMs, document: doc } = opts;
  const gate = createRequestGate();
  let state: LiveResultsState = { results: null, stale: false, refreshedAt: null };
  let stopped = false;

  const load = async (periodic: boolean) => {
    if (periodic && gate.busy()) return;
    const id = gate.start();
    let results: PublicResults | null = null;
    try {
      const { data, error } = await fetch();
      if (!error && data != null) {
        const parsed = publicResultsSchema.safeParse(data);
        if (parsed.success) results = parsed.data;
      }
    } catch {
      // Réseau : on garde les dernières données.
    }
    if (!gate.finish(id) || stopped) return;
    state = results ? { results, stale: false, refreshedAt: new Date() } : { ...state, stale: true };
    onState(state);
  };

  void load(false);
  const tick = setInterval(() => {
    if (!doc.hidden) void load(true);
  }, intervalMs);
  const onVisible = () => {
    if (!doc.hidden) void load(false);
  };
  doc.addEventListener("visibilitychange", onVisible);

  const stop = () => {
    stopped = true;
    clearInterval(tick);
    doc.removeEventListener("visibilitychange", onVisible);
  };
  return Object.assign(stop, {
    refresh: () => {
      if (!stopped) void load(false);
    },
  });
}

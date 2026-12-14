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
import { createRequestGate } from "@/lib/results/polling";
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

/** Délai entre un signal et la relecture qu'il provoque. */
export const SIGNAL_DEBOUNCE_MS = 1_000;

export function startLiveFeed(opts: {
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  onState: (state: LiveFeedState) => void;
  intervalMs: number;
  document: LiveResultsDocument;
  subscribe?: (onSignal: () => void) => () => void;
}): (() => void) & { refresh: () => void } {
  const { fetch, onState, intervalMs, document: doc, subscribe } = opts;
  const gate = createRequestGate();
  let state: LiveFeedState = { live: null, offsetMs: 0, stale: false, refreshedAt: null };
  let stopped = false;
  let pendingSignal: ReturnType<typeof setTimeout> | null = null;

  const load = async (periodic: boolean) => {
    if (periodic && gate.busy()) return;
    const id = gate.start();
    let live: PublicLive | null = null;
    let offsetMs = state.offsetMs;
    const startedAt = Date.now();
    try {
      const { data, error } = await fetch();
      if (!error && data != null) {
        const parsed = publicLiveSchema.safeParse(data);
        if (parsed.success) {
          live = parsed.data;
          offsetMs = serverOffsetMs(live.serverNow, startedAt, Date.now());
        }
      }
    } catch {
      // Réseau : on garde les dernières données.
    }
    if (!gate.finish(id) || stopped) return;
    state = live ? { live, offsetMs, stale: false, refreshedAt: new Date() } : { ...state, stale: true };
    onState(state);
  };

  const onSignal = () => {
    if (stopped || pendingSignal !== null) return;
    pendingSignal = setTimeout(() => {
      pendingSignal = null;
      if (!stopped && !doc.hidden) void load(false);
    }, SIGNAL_DEBOUNCE_MS);
  };

  void load(false);
  const tick = setInterval(() => {
    if (!doc.hidden) void load(true);
  }, intervalMs);
  const onVisible = () => {
    if (!doc.hidden) void load(false);
  };
  doc.addEventListener("visibilitychange", onVisible);
  const unsubscribe = subscribe?.(onSignal);

  const stop = () => {
    stopped = true;
    clearInterval(tick);
    if (pendingSignal !== null) clearTimeout(pendingSignal);
    doc.removeEventListener("visibilitychange", onVisible);
    unsubscribe?.();
  };
  // Relecture immédiate (après une action de la table) ; la plus récente l'emporte.
  return Object.assign(stop, {
    refresh: () => {
      if (!stopped) void load(false);
    },
  });
}

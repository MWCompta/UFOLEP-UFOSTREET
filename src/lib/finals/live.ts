/**
 * Lecture en direct de `public_finals`, sans React : même contrat que `startLiveFeed`
 * (lecture au démarrage puis toutes les `intervalMs` tant que l'onglet est visible, tour sauté
 * si une lecture est en cours, relecture au retour sur l'onglet, seule la dernière lecture
 * lancée appliquée, dernières données gardées + `stale` en cas d'échec ou de réponse illisible).
 * Un signal temps réel provoque une relecture 1 s après le premier signal d'une rafale.
 * `public_finals` renvoie null quand le tournoi n'est pas publié : état valide « sans tableau ».
 */
import { SIGNAL_DEBOUNCE_MS } from "@/lib/live/feed";
import type { LiveResultsDocument } from "@/lib/results/live";
import { createRequestGate } from "@/lib/results/polling";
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
  document: LiveResultsDocument;
  subscribe?: (onSignal: () => void) => () => void;
}): (() => void) & { refresh: () => void } {
  const { fetch, onState, intervalMs, document: doc, subscribe } = opts;
  const gate = createRequestGate();
  let state: FinalsFeedState = { finals: null, stale: false, loaded: false };
  let stopped = false;
  let pendingSignal: ReturnType<typeof setTimeout> | null = null;

  const load = async (periodic: boolean) => {
    if (periodic && gate.busy()) return;
    const id = gate.start();
    let next: FinalsFeedState | null = null;
    try {
      const { data, error } = await fetch();
      if (!error) {
        if (data === null) next = { finals: null, stale: false, loaded: true };
        else {
          const parsed = publicFinalsSchema.safeParse(data);
          if (parsed.success) next = { finals: parsed.data, stale: false, loaded: true };
        }
      }
    } catch {
      // Réseau : on garde les dernières données.
    }
    if (!gate.finish(id) || stopped) return;
    state = next ?? { ...state, stale: true };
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
  return Object.assign(stop, {
    refresh: () => {
      if (!stopped) void load(false);
    },
  });
}

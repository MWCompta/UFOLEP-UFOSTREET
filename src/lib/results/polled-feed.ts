/**
 * Planificateur commun des lectures publiques en direct (résultats, déroulé, phase finale), sans React :
 * lecture au démarrage puis toutes les `intervalMs` tant que l'onglet est visible (tour sauté si une
 * lecture est en cours), relecture au retour sur l'onglet, seule la réponse de la dernière lecture
 * lancée appliquée. Un échec (`read` renvoie null) garde les dernières données et lève `stale`.
 * Un signal temps réel (`subscribe`) provoque une relecture 1 s après le premier signal d'une rafale
 * (plusieurs signaux rapprochés : une seule relecture). `refresh()` (sur la fonction d'arrêt renvoyée)
 * relit tout de suite.
 */
import { createRequestGate } from "./polling";

export type PolledDocument = {
  hidden: boolean;
  addEventListener(type: "visibilitychange", fn: () => void): void;
  removeEventListener(type: "visibilitychange", fn: () => void): void;
};

/** Délai entre un signal et la relecture qu'il provoque. */
export const SIGNAL_DEBOUNCE_MS = 1_000;

export function startPolledFeed<S extends { stale: boolean }>(opts: {
  initial: S;
  fetch: () => PromiseLike<{ data: unknown; error: unknown }>;
  /** Nouvel état d'après la réponse, ou null si elle est inutilisable (erreur, forme illisible). */
  read: (res: { data: unknown; error: unknown }, timing: { startedAt: number; endedAt: number }, prev: S) => S | null;
  onState: (state: S) => void;
  /** null : une seule lecture, ni périodique ni au retour sur l'onglet. */
  intervalMs: number | null;
  document: PolledDocument;
  subscribe?: (onSignal: () => void) => () => void;
}): (() => void) & { refresh: () => void } {
  const { fetch, read, onState, intervalMs, document: doc, subscribe } = opts;
  const gate = createRequestGate();
  let state = opts.initial;
  let stopped = false;
  let pendingSignal: ReturnType<typeof setTimeout> | null = null;

  const load = async (periodic: boolean) => {
    if (periodic && gate.busy()) return;
    const id = gate.start();
    let next: S | null = null;
    const startedAt = Date.now();
    try {
      next = read(await fetch(), { startedAt, endedAt: Date.now() }, state);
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
  const tick =
    intervalMs === null
      ? undefined
      : setInterval(() => {
          if (!doc.hidden) void load(true);
        }, intervalMs);
  const onVisible = () => {
    if (!doc.hidden && intervalMs !== null) void load(false);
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

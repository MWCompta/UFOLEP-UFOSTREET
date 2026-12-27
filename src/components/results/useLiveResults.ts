"use client";

import { useEffect, useRef, useState } from "react";
import { usePublicRefreshMs } from "@/components/live/RefreshInterval";
import { SIGNAL_DEBOUNCE_MS } from "@/lib/live/feed";
import { subscribeLiveSignal } from "@/lib/live/signal";
import { startLiveResults, type LiveResultsState } from "@/lib/results/live";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Résultats publics en direct (`public_results`), lus par le navigateur avec le
 * client anonyme : au montage, à l'intervalle réglé par l'architecte (10 s par défaut) quand l'onglet est visible et au
 * retour sur l'onglet. Les dernières données valides restent affichées en cas
 * d'échec (`stale`). Aucun calcul côté serveur.
 * Avec `signalOf` (identifiant du tournoi, écran géant) : relecture aussi à chaque
 * signal temps réel du tournoi (canal partagé avec le déroulé, anti-rebond 1 s).
 * `slug` null : aucune lecture (la page les fait déjà, ou n'en a pas besoin) ;
 * `intervalMs` null : une seule lecture.
 */
const EMPTY: LiveResultsState = { results: null, stale: false, refreshedAt: null };

export function useLiveResults(
  slug: string | null,
  interval?: number | null,
  signalOf: string | null = null,
): LiveResultsState {
  const publicMs = usePublicRefreshMs();
  const intervalMs = interval === undefined ? publicMs : interval;
  // État lié au tournoi lu : un autre slug repart de zéro (pas de données d'un autre tournoi).
  const [state, setState] = useState<LiveResultsState & { slug: string | null }>({ ...EMPTY, slug });
  const feed = useRef<{ refresh: () => void } | null>(null);
  useEffect(() => {
    if (slug === null) return;
    const supabase = createBrowserSupabase();
    const stop = startLiveResults({
      fetch: () => supabase.rpc("public_results", { p_slug: slug }),
      onState: (s) => setState({ ...s, slug }),
      intervalMs,
      document,
    });
    feed.current = stop;
    return () => {
      feed.current = null;
      stop();
    };
  }, [slug, intervalMs]);
  useEffect(() => {
    if (!signalOf) return;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeLiveSignal(createBrowserSupabase(), signalOf, () => {
      if (pending !== null) return;
      pending = setTimeout(() => {
        pending = null;
        if (!document.hidden) feed.current?.refresh();
      }, SIGNAL_DEBOUNCE_MS);
    });
    return () => {
      if (pending !== null) clearTimeout(pending);
      unsubscribe();
    };
  }, [signalOf]);
  if (state.slug !== slug) return EMPTY;
  const { results, stale, refreshedAt } = state;
  return { results, stale, refreshedAt };
}

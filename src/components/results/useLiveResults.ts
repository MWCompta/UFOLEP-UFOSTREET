"use client";

import { useEffect, useState } from "react";
import { startLiveResults, type LiveResultsState } from "@/lib/results/live";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Résultats publics en direct (`public_results`), lus par le navigateur avec le
 * client anonyme : au montage, toutes les 10 s quand l'onglet est visible et au
 * retour sur l'onglet. Les dernières données valides restent affichées en cas
 * d'échec (`stale`). Aucun calcul côté serveur.
 */
export function useLiveResults(slug: string, intervalMs = 10_000): LiveResultsState {
  const [state, setState] = useState<LiveResultsState>({ results: null, stale: false, refreshedAt: null });
  useEffect(() => {
    const supabase = createBrowserSupabase();
    return startLiveResults({
      fetch: () => supabase.rpc("public_results", { p_slug: slug }),
      onState: setState,
      intervalMs,
      document,
    });
  }, [slug, intervalMs]);
  return state;
}

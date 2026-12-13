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
const EMPTY: LiveResultsState = { results: null, stale: false, refreshedAt: null };

export function useLiveResults(slug: string, intervalMs = 10_000): LiveResultsState {
  // État lié au tournoi lu : un autre slug repart de zéro (pas de données d'un autre tournoi).
  const [state, setState] = useState<LiveResultsState & { slug: string }>({ ...EMPTY, slug });
  useEffect(() => {
    const supabase = createBrowserSupabase();
    return startLiveResults({
      fetch: () => supabase.rpc("public_results", { p_slug: slug }),
      onState: (s) => setState({ ...s, slug }),
      intervalMs,
      document,
    });
  }, [slug, intervalMs]);
  if (state.slug !== slug) return EMPTY;
  const { results, stale, refreshedAt } = state;
  return { results, stale, refreshedAt };
}

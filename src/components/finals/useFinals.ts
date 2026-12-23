"use client";

import { useEffect, useState } from "react";
import { startFinalsFeed } from "@/lib/finals/live";
import type { PublicFinals } from "@/lib/finals/schemas";
import { subscribeLiveSignal } from "@/lib/live/signal";
import { createBrowserSupabase } from "@/lib/supabase/browser";

/**
 * Phase finale publique (`public_finals`), lue par le navigateur avec le client anonyme : au montage,
 * toutes les 10 s quand l'onglet est visible et au retour sur l'onglet (mêmes règles que
 * `useLiveResults`). Avec `signalOf` (identifiant du tournoi) : relecture aussi à chaque signal temps
 * réel du tournoi (anti-rebond 1 s). Les dernières données valides restent affichées en cas d'échec.
 * Null : pas encore lu, ou aucune phase finale lisible (tournoi non publié).
 */
export function useFinals(
  slug: string,
  opts: { signalOf?: string | null; intervalMs?: number } = {},
): PublicFinals | null {
  const { signalOf = null, intervalMs = 10_000 } = opts;
  // État lié au tournoi lu : un autre slug repart de zéro (pas de données d'un autre tournoi).
  const [state, setState] = useState<{ slug: string; finals: PublicFinals | null }>({ slug, finals: null });
  useEffect(() => {
    const supabase = createBrowserSupabase();
    return startFinalsFeed({
      fetch: () => supabase.rpc("public_finals", { p_slug: slug }),
      onState: (s) => setState({ slug, finals: s.finals }),
      intervalMs,
      document,
      subscribe: signalOf ? (onSignal) => subscribeLiveSignal(supabase, signalOf, onSignal) : undefined,
    });
  }, [slug, signalOf, intervalMs]);
  return state.slug === slug ? state.finals : null;
}

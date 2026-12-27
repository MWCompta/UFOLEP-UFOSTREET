"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePublicRefreshMs } from "@/components/live/RefreshInterval";
import { startFinalsFeed } from "@/lib/finals/live";
import type { PublicFinals } from "@/lib/finals/schemas";
import { subscribeLiveSignal } from "@/lib/live/signal";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type FeedOptions = { signalOf?: string | null; intervalMs?: number };

/**
 * Phase finale publique (`public_finals`) avec `refresh()` (relecture immédiate après une action de la
 * table) et `loaded` (une réponse valide au moins). Voir `useFinals`.
 */
export function useFinalsFeed(
  slug: string,
  opts: FeedOptions = {},
): { finals: PublicFinals | null; loaded: boolean; refresh: () => void } {
  const publicMs = usePublicRefreshMs();
  const { signalOf = null, intervalMs = publicMs } = opts;
  // État lié au tournoi lu : un autre slug repart de zéro (pas de données d'un autre tournoi).
  const [state, setState] = useState<{ slug: string; finals: PublicFinals | null; loaded: boolean }>({
    slug,
    finals: null,
    loaded: false,
  });
  const feed = useRef<{ refresh: () => void } | null>(null);
  const refresh = useCallback(() => feed.current?.refresh(), []);
  useEffect(() => {
    const supabase = createBrowserSupabase();
    const stop = startFinalsFeed({
      fetch: () => supabase.rpc("public_finals", { p_slug: slug }),
      onState: (s) => setState({ slug, finals: s.finals, loaded: s.loaded }),
      intervalMs,
      document,
      subscribe: signalOf ? (onSignal) => subscribeLiveSignal(supabase, signalOf, onSignal) : undefined,
    });
    feed.current = stop;
    return () => {
      feed.current = null;
      stop();
    };
  }, [slug, signalOf, intervalMs]);
  return state.slug === slug
    ? { finals: state.finals, loaded: state.loaded, refresh }
    : { finals: null, loaded: false, refresh };
}

/**
 * Phase finale publique (`public_finals`), lue par le navigateur avec le client anonyme : au montage,
 * toutes les 10 s quand l'onglet est visible et au retour sur l'onglet (mêmes règles que
 * `useLiveResults`). Avec `signalOf` (identifiant du tournoi) : relecture aussi à chaque signal temps
 * réel du tournoi (anti-rebond 1 s). Les dernières données valides restent affichées en cas d'échec.
 * Null : pas encore lu, ou aucune phase finale lisible (tournoi non publié).
 */
export function useFinals(slug: string, opts: FeedOptions = {}): PublicFinals | null {
  return useFinalsFeed(slug, opts).finals;
}

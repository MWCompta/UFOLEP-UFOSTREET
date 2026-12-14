"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startLiveFeed, type LiveFeedState } from "@/lib/live/feed";
import { subscribeLiveSignal } from "@/lib/live/signal";
import { createBrowserSupabase } from "@/lib/supabase/browser";

const EMPTY: LiveFeedState = { live: null, offsetMs: 0, stale: false, refreshedAt: null };

/**
 * Déroulé en direct (`public_live`) lu par le navigateur avec le client anonyme :
 * au montage, toutes les `intervalMs` quand l'onglet est visible et au retour sur
 * l'onglet. Avec `realtime`, s'abonne au signal du tournoi (canal broadcast
 * `tournament:<id>`, événement `changed`) dès que l'identifiant est connu : chaque
 * signal fait relire (anti-rebond 1 s) ; la relecture périodique reste le repli.
 * Désabonnement au démontage ou au changement de slug. Aucun calcul côté serveur.
 * `refresh()` relit tout de suite (après une action de la table).
 */
export function useLiveFeed(
  slug: string,
  opts: { intervalMs: number; realtime: boolean },
): LiveFeedState & { refresh: () => void } {
  const { intervalMs, realtime } = opts;
  // État lié au tournoi lu : un autre slug repart de zéro.
  const [state, setState] = useState<LiveFeedState & { slug: string }>({ ...EMPTY, slug });
  const feed = useRef<{ refresh: () => void } | null>(null);
  const refresh = useCallback(() => feed.current?.refresh(), []);
  useEffect(() => {
    const supabase = createBrowserSupabase();
    let onSignal: (() => void) | null = null;
    let channelOf: string | null = null;
    let unsubscribe: (() => void) | null = null;
    const stop = startLiveFeed({
      fetch: () => supabase.rpc("public_live", { p_slug: slug }),
      onState: (s) => {
        setState({ ...s, slug });
        const id = s.live?.tournamentId;
        if (onSignal && id && id !== channelOf) {
          unsubscribe?.();
          channelOf = id;
          unsubscribe = subscribeLiveSignal(supabase, id, onSignal);
        }
      },
      intervalMs,
      document,
      subscribe: realtime
        ? (fn) => {
            onSignal = fn;
            return () => {
              onSignal = null;
              unsubscribe?.();
              unsubscribe = null;
            };
          }
        : undefined,
    });
    feed.current = stop;
    return () => {
      feed.current = null;
      stop();
    };
  }, [slug, intervalMs, realtime]);
  if (state.slug !== slug) return { ...EMPTY, refresh };
  const { live, offsetMs, stale, refreshedAt } = state;
  return { live, offsetMs, stale, refreshedAt, refresh };
}

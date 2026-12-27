"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { LiveFeedState } from "@/lib/live/feed";
import { usePublicRefreshMs } from "./RefreshInterval";
import { useLiveFeed } from "./useLiveFeed";

const EMPTY: LiveFeedState = { live: null, offsetMs: 0, stale: false, refreshedAt: null };
const LiveContext = createContext<LiveFeedState>(EMPTY);

/**
 * Déroulé en direct pour les pages publiques : une seule lecture de `public_live`
 * (à l'intervalle réglé par l'architecte, 10 s par défaut, sans temps réel) partagée par le bandeau, le chrono, les heures
 * décalées et le classement. Le rendu serveur ne dépend pas de ce contexte : sans
 * lecture (chargement, échec), les composants affichent le planning publié.
 */
export function LiveProvider({ slug, children }: { slug: string; children: ReactNode }) {
  const intervalMs = usePublicRefreshMs();
  const { live, offsetMs, stale, refreshedAt } = useLiveFeed(slug, { intervalMs, realtime: false });
  return <LiveContext value={{ live, offsetMs, stale, refreshedAt }}>{children}</LiveContext>;
}

/** `LiveProvider` seulement si `active` ; sinon le contenu seul, sans relecture du déroulé. */
export function LiveWhen({ active, slug, children }: { active: boolean; slug: string; children: ReactNode }) {
  return active ? <LiveProvider slug={slug}>{children}</LiveProvider> : children;
}

/** Dernière lecture du déroulé (vide hors `LiveProvider` ou avant la première lecture). */
export function useLive(): LiveFeedState {
  return useContext(LiveContext);
}

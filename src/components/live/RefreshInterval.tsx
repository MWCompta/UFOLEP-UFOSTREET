"use client";

import { createContext, useContext, type ReactNode } from "react";
import { DEFAULT_PUBLIC_REFRESH_MS } from "@/lib/settings/public-refresh";

const RefreshIntervalContext = createContext<number>(DEFAULT_PUBLIC_REFRESH_MS);

/** Intervalle de relecture des pages publiques (réglage de l'architecte), lu par le serveur. */
export function RefreshIntervalProvider({ ms, children }: { ms: number; children: ReactNode }) {
  return <RefreshIntervalContext value={ms}>{children}</RefreshIntervalContext>;
}

/** Intervalle de relecture en millisecondes ; 10 s hors pages publiques (espaces staff et gestion). */
export function usePublicRefreshMs(): number {
  return useContext(RefreshIntervalContext);
}

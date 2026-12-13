"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { recordCardChange, type CardChanges, type MatchCards } from "@/lib/results/card-usage";

type CardUsage = { changes: CardChanges; report: (matchId: string, before: MatchCards, after: MatchCards) => void };

const CardUsageContext = createContext<CardUsage | null>(null);

/**
 * Écran de saisie : partage entre les rencontres affichées les cartes coachs
 * enregistrées pendant la session (l'enregistrement ne re-rend pas la page).
 */
export function CardUsageProvider({ children }: { children: React.ReactNode }) {
  const [changes, setChanges] = useState<CardChanges>({});
  const report = useCallback(
    (matchId: string, before: MatchCards, after: MatchCards) =>
      setChanges((prev) => recordCardChange(prev, matchId, before, after)),
    [],
  );
  const value = useMemo(() => ({ changes, report }), [changes, report]);
  return <CardUsageContext.Provider value={value}>{children}</CardUsageContext.Provider>;
}

/** Null hors de l'écran de saisie (table de marque : cartes relues dans staff_results). */
export function useCardUsage(): CardUsage | null {
  return useContext(CardUsageContext);
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { SIGNAL_DEBOUNCE_MS } from "@/lib/live/feed";
import { subscribeLiveSignal } from "@/lib/live/signal";
import { createRequestGate } from "@/lib/results/polling";
import { staffResultsSchema, type StaffResults } from "@/lib/results/schemas";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export const REFRESH_MS = 10_000;

export type StaffResultsState = {
  staff: StaffResults | null;
  /** Message de la dernière lecture en échec (les dernières données lues restent affichées). */
  error: string | null;
  /** Heure de la dernière lecture (sert de « maintenant » aux calculs de la grille). */
  now: Date;
  refreshedAt: Date | null;
};

/**
 * staff_results lu dans le navigateur (aucun calcul côté serveur) : au montage,
 * toutes les 10 s (lecture sautée si une autre est en cours ou si l'onglet est
 * caché), au retour sur l'onglet et après chaque action (`refresh`). Seule la
 * réponse de la dernière lecture lancée est appliquée : une lecture périodique
 * partie avant un enregistrement ne peut pas écraser la lecture d'après.
 * Avec `realtime`, chaque signal du tournoi (résultat enregistré sur un autre
 * appareil, fermeture d'atelier…) fait relire 1 s après (anti-rebond).
 */
export function useStaffResults(
  tournamentId: string,
  opts: { realtime?: boolean } = {},
): StaffResultsState & { refresh: () => Promise<void> } {
  const realtime = opts.realtime ?? false;
  const supabase = useMemo(() => createBrowserSupabase(), []);
  const [gate] = useState(createRequestGate);
  const [state, setState] = useState<StaffResultsState>(() => ({
    staff: null,
    error: null,
    now: new Date(),
    refreshedAt: null,
  }));

  const load = useCallback(
    async (periodic: boolean) => {
      if (periodic && gate.busy()) return;
      const id = gate.start();
      let reply: { data: unknown; error: { code?: string; message?: string } | null };
      try {
        reply = await supabase.rpc("staff_results", { p_tournament_id: tournamentId });
      } catch {
        reply = { data: null, error: { message: "network" } };
      }
      if (!gate.finish(id)) return;
      const at = new Date();
      const { data, error } = reply;
      let message: string | null = null;
      let staff: StaffResults | null = null;
      if (error) message = tournamentErrorMessage(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : ""));
      else if (data == null) message = tournamentErrorMessage("RESULTS_CLOSED");
      else {
        const parsed = staffResultsSchema.safeParse(data);
        if (parsed.success) staff = parsed.data;
        else message = tournamentErrorMessage("");
      }
      setState((prev) =>
        staff ? { staff, error: null, now: at, refreshedAt: at } : { ...prev, error: message, now: at },
      );
    },
    [gate, supabase, tournamentId],
  );

  useEffect(() => {
    const first = setTimeout(() => void load(false), 0);
    const tick = setInterval(() => {
      if (!document.hidden) void load(true);
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    let pendingSignal: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = realtime
      ? subscribeLiveSignal(supabase, tournamentId, () => {
          if (pendingSignal !== null) return;
          pendingSignal = setTimeout(() => {
            pendingSignal = null;
            if (!document.hidden) void load(false);
          }, SIGNAL_DEBOUNCE_MS);
        })
      : null;
    return () => {
      clearTimeout(first);
      clearInterval(tick);
      if (pendingSignal !== null) clearTimeout(pendingSignal);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe?.();
    };
  }, [load, realtime, supabase, tournamentId]);

  const refresh = useCallback(() => load(false), [load]);
  return { ...state, refresh };
}

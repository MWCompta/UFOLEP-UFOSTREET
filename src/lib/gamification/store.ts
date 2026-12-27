/**
 * Calcul et enregistrement des trophées d'un tournoi clos (spec module 8 § 8). Les lectures publiques
 * passent par le client de la session (elles ne sont pas ouvertes au rôle de service) ; seule
 * l'écriture utilise le client de service, pour qu'aucun trophée ne puisse être fabriqué. L'appelant
 * contrôle les droits sur le tournoi.
 */
import "server-only";
import { computeGamification } from "@/domain/gamification/compute";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { parsed, parsedOrNull } from "@/lib/closure/fetch";
import { publicLiveSchema } from "@/lib/live/schemas";
import { publicResultsSchema } from "@/lib/results/schemas";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";
import { readGamification } from "./fetch";
import { gamificationInput } from "./projection";
import { trophyRows, type TrophyRows } from "./schemas";

export type StoreResult = { ok: true } | { ok: false; code: string };

/** Trophées calculés depuis la base ; null si une lecture est en erreur ou illisible. */
async function computeTrophies(slug: string): Promise<TrophyRows | null> {
  const supabase = await createServerSupabase();
  const [scheduleRes, resultsRes, liveRes, gamification] = await Promise.all([
    supabase.rpc("public_schedule", { p_slug: slug }),
    supabase.rpc("public_results", { p_slug: slug }),
    supabase.rpc("public_live", { p_slug: slug }),
    readGamification(supabase, slug),
  ]);
  const schedule = parsedOrNull("public_schedule", scheduleRes, publishedScheduleSchema);
  if (!schedule) return null;
  // Aucun planning publié : aucune rencontre, aucun trophée.
  if (!schedule.data) return { teams: [], collective: [] };
  const results = parsed("public_results", resultsRes, publicResultsSchema);
  const live = parsedOrNull("public_live", liveRes, publicLiveSchema);
  // Des trophées calculés sans ces données seraient faux : rien n'est écrit.
  if (!results || !live || !gamification) return null;
  return trophyRows(
    computeGamification(
      gamificationInput({
        snapshot: schedule.data.snapshot,
        results: results.data,
        live: live.data,
        gamification,
        closed: true,
      }),
    ),
  );
}

/** Remplace les trophées enregistrés du tournoi. Ne lève jamais : un échec est rendu et journalisé. */
export async function storeTrophies(tournamentId: string, slug: string): Promise<StoreResult> {
  try {
    const rows = await computeTrophies(slug);
    if (!rows) return { ok: false, code: "READ_ERROR" };
    const { error } = await createAdminSupabase().rpc("store_tournament_trophies", {
      p_tournament_id: tournamentId,
      p_teams: rows.teams,
      p_collective: rows.collective,
    });
    if (!error) return { ok: true };
    console.error("store_tournament_trophies", tournamentId, error.message);
    return { ok: false, code: rpcErrorCode(error) || "inconnue" };
  } catch (error) {
    console.error("storeTrophies", tournamentId, error);
    return { ok: false, code: "inconnue" };
  }
}

import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import type { TournamentStatus } from "@/domain/tournament/status";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { publicFinalsSchema } from "@/lib/finals/schemas";
import { publicLiveSchema } from "@/lib/live/schemas";
import { publicResultsSchema } from "@/lib/results/schemas";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import { buildClosure, type Closure } from "./results";

export type ClosureTournament = {
  id: string;
  name: string;
  slug: string;
  location: string;
  /** AAAA-MM-JJ. */
  startsOn: string;
  endsOn: string;
  status: TournamentStatus;
  /** Format de la phase finale (« none » : sans phase finale). */
  finalsFormat: FinalsFormat;
};

/**
 * Résultats de clôture d'un tournoi par son adresse publique, à partir des lectures publiques du
 * classement (`public_schedule`, `public_results`, `public_finals`, `public_live`) et du tournoi
 * (statut, format de la phase finale). Mémorisé par requête. `notFound()` si le tournoi est absent ou
 * en brouillon ; `closure = null` si le planning n'est pas publié ou si les résultats sont illisibles
 * (journalisé), comme si la phase finale (`public_finals`) ou le déroulé (`public_live`) est en erreur ou
 * illisible : jamais de résultat partiel. Null de ces lectures (non publié) : calcul sans eux.
 */
export const loadClosure = cache(async function loadClosure(
  slug: string,
): Promise<{ tournament: ClosureTournament; closure: Closure | null }> {
  const supabase = await createServerSupabase();
  const [{ schedule }, tournamentRes, resultsRes, finalsRes, liveRes] = await Promise.all([
    loadPublicSchedule(slug),
    supabase.from("tournaments").select(TOURNAMENT_COLUMNS).eq("slug", slug).neq("status", "draft").maybeSingle(),
    supabase.rpc("public_results", { p_slug: slug }),
    supabase.rpc("public_finals", { p_slug: slug }),
    supabase.rpc("public_live", { p_slug: slug }),
  ]);
  if (tournamentRes.error) console.error("tournaments", tournamentRes.error.message);
  if (!tournamentRes.data) notFound();
  const t = toTournamentRow(tournamentRes.data as Record<string, unknown>);
  const tournament: ClosureTournament = {
    id: t.id,
    name: t.name,
    slug: t.slug,
    location: t.location,
    startsOn: t.starts_on,
    endsOn: t.ends_on,
    status: t.status,
    finalsFormat: t.finals.format,
  };
  if (!schedule) return { tournament, closure: null };

  if (resultsRes.error) console.error("public_results", resultsRes.error.message);
  const results = resultsRes.error ? null : publicResultsSchema.safeParse(resultsRes.data);
  if (results && !results.success) console.error("public_results : forme invalide", results.error.message);
  if (!results?.success) return { tournament, closure: null };

  // Phase finale ou déroulé illisible : pas de résultat partiel (places ou ateliers fermés faux).
  if (finalsRes.error) console.error("public_finals", finalsRes.error.message);
  const finals = finalsRes.error ? null : finalsRes.data == null ? { success: true as const, data: null } : publicFinalsSchema.safeParse(finalsRes.data);
  if (finals && !finals.success) console.error("public_finals : forme invalide", finals.error.message);
  if (liveRes.error) console.error("public_live", liveRes.error.message);
  const live = liveRes.error ? null : liveRes.data == null ? { success: true as const, data: null } : publicLiveSchema.safeParse(liveRes.data);
  if (live && !live.success) console.error("public_live : forme invalide", live.error.message);
  if (!finals?.success || !live?.success) return { tournament, closure: null };

  return {
    tournament,
    closure: buildClosure({
      snapshot: schedule.snapshot,
      results: results.data,
      finals: finals.data,
      tieBreakers: results.data.tieBreakers,
      finalsFormat: tournament.finalsFormat,
      live: live.data && { delays: live.data.delays, closedWorkshopIds: live.data.closedWorkshopIds },
    }),
  };
});

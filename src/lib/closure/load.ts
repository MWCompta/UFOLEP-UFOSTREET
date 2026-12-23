import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import type { TournamentStatus } from "@/domain/tournament/status";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import { fetchClosure } from "./fetch";
import type { Closure } from "./results";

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
 * Résultats de clôture d'un tournoi par son adresse publique (`fetchClosure` côté serveur), avec
 * l'en-tête du tournoi. Mémorisé par requête. `notFound()` si le tournoi est absent ou en brouillon ;
 * `closure = null` si le planning n'est pas publié ou si les résultats sont illisibles (journalisé).
 */
export const loadClosure = cache(async function loadClosure(
  slug: string,
): Promise<{ tournament: ClosureTournament; closure: Closure | null }> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (error) console.error("tournaments", error.message);
  if (!data) notFound();
  const t = toTournamentRow(data as Record<string, unknown>);
  const fetched = await fetchClosure(supabase, slug, t.finals.format);
  return {
    tournament: {
      id: t.id,
      name: t.name,
      slug: t.slug,
      location: t.location,
      startsOn: t.starts_on,
      endsOn: t.ends_on,
      status: t.status,
      finalsFormat: t.finals.format,
    },
    closure: fetched.ok ? fetched.closure : null,
  };
});

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";

export type QualificationResult = { ok: true } | ActionFailure;

const uuid = z.string().uuid();

/**
 * Confirme la qualifiée nationale d'une catégorie (spec module 6a § 5.3) : l'équipe proposée
 * (`designated` faux) ou une autre équipe de la catégorie ayant pris part, motif obligatoire. Les
 * contrôles (droits, tournoi terminé non archivé, équipe, motif) sont ceux de la base.
 */
export async function confirmQualification(
  tournamentId: string,
  categoryId: string,
  teamId: string,
  designated: boolean,
  reason?: string,
): Promise<QualificationResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!uuid.safeParse(categoryId).success || !uuid.safeParse(teamId).success || typeof designated !== "boolean") {
    return failure("INVALID_FORM");
  }
  const motif = typeof reason === "string" ? reason.trim() : "";
  if (designated && !motif) return failure("QUALIFICATION_REASON_REQUIRED");

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("confirm_national_qualification", {
    p_tournament_id: tournament.id,
    p_category_id: categoryId,
    p_team_id: teamId,
    p_designated: designated,
    p_reason: designated ? motif : null,
  });
  if (error) return rpcFailure(error);
  revalidatePath(`/espace/tournois/${tournament.id}/resultats`);
  return { ok: true };
}

/** Annule la qualifiée nationale d'une catégorie, tant que le tournoi n'est pas archivé. */
export async function cancelQualification(tournamentId: string, categoryId: string): Promise<QualificationResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!uuid.safeParse(categoryId).success) return failure("INVALID_FORM");

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("cancel_national_qualification", {
    p_tournament_id: tournament.id,
    p_category_id: categoryId,
  });
  if (error) return rpcFailure(error);
  revalidatePath(`/espace/tournois/${tournament.id}/resultats`);
  return { ok: true };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { storeTrophies } from "@/lib/gamification/store";
import {
  correctClosedResult,
  failure,
  rpcFailure,
  type ActionFailure,
  type SaveInput,
  type SaveResult,
} from "@/lib/results/save";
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

// ---------------------------------------------------------------------------
// Correction avec motif après la fin du tournoi (spec module 6a § 5.4)
// ---------------------------------------------------------------------------
//
// Chargé du tournoi ou architecte ; tournoi « Terminé » ; motif obligatoire ; mêmes verrous que
// pendant le tournoi : la base fait foi (correct_closed_*). Pas de revalidatePath : l'onglet relit
// les résultats dans le navigateur (limite CPU des Workers).

export type CorrectionResult = { ok: true } | ActionFailure;

const score = z.number().int().min(0).max(999).nullable();
/** Motif rogné ; vide : CORRECTION_REASON_REQUIRED ; au-delà de 500 caractères (comme la base) : INVALID_REASON. */
const reasonOf = (reason: unknown): { ok: true; value: string } | ActionFailure => {
  const value = typeof reason === "string" ? reason.trim() : "";
  if (!value) return failure("CORRECTION_REASON_REQUIRED");
  if ([...value].length > 500) return failure("INVALID_REASON");
  return { ok: true, value };
};

/**
 * Rencontre préliminaire : scores ou forfaits ; cartes coachs reprises telles qu'enregistrées. Les
 * trophées sont recalculés ensuite (spec module 8 § 8) ; leur échec n'annule pas la correction.
 */
export async function correctClosedMatch(input: SaveInput): Promise<SaveResult> {
  const { tournament } = await requireTournamentManager(input?.tournamentId);
  const reason = reasonOf(input?.reason);
  if (!reason.ok) return reason;
  const supabase = await createServerSupabase();
  const result = await correctClosedResult(supabase, { ...input, reason: reason.value });
  if (result.ok) {
    // `tournament` est bien celui de la rencontre corrigée : `correctClosedResult` refuse (FORBIDDEN)
    // une rencontre absente des résultats de `input.tournamentId`, contrôlé ci-dessus.
    const trophies = await storeTrophies(tournament.id, tournament.slug);
    if (!trophies.ok) console.error("Trophées non recalculés après correction", tournament.id, trophies.code);
  }
  return result;
}

/** Période d'une rencontre de phase finale terminée (vainqueur recalculé par la base). */
export async function correctClosedFinalPeriod(
  tournamentId: string,
  input: { matchId: string; idx: number; scoreA: number | null; scoreB: number | null; winnerSide: "a" | "b" | null; reason: string },
): Promise<CorrectionResult> {
  await requireTournamentManager(tournamentId);
  const parsed = z
    .object({
      matchId: uuid,
      idx: z.number().int().min(0).max(20),
      scoreA: score,
      scoreB: score,
      winnerSide: z.enum(["a", "b"]).nullable(),
    })
    .safeParse(input);
  if (!parsed.success) return failure("INVALID_FORM");
  const { matchId, idx, scoreA, scoreB, winnerSide } = parsed.data;
  // Jamais d'effacement en correction (la base le refuse aussi) ; deux scores ou aucun.
  if ((scoreA === null) !== (scoreB === null) || (scoreA === null && winnerSide === null)) return failure("INVALID_FORM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("correct_closed_final_period", {
    p_match_id: matchId,
    p_idx: idx,
    p_score_a: scoreA,
    p_score_b: scoreB,
    p_winner_side: winnerSide,
    p_reason: reason.value,
  });
  return error ? rpcFailure(error) : { ok: true };
}

/** Forfait d'une équipe en phase finale (double forfait sur une rencontre déjà gagnée par forfait). */
export async function correctClosedFinalForfeit(
  tournamentId: string,
  input: { matchId: string; teamId: string; reason: string },
): Promise<CorrectionResult> {
  await requireTournamentManager(tournamentId);
  if (!uuid.safeParse(input?.matchId).success || !uuid.safeParse(input?.teamId).success) return failure("INVALID_TEAM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("correct_closed_final_forfeit", {
    p_match_id: input.matchId,
    p_team_id: input.teamId,
    p_reason: reason.value,
  });
  return error ? rpcFailure(error) : { ok: true };
}

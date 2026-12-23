"use server";

import { z } from "zod";
import { buildBracket } from "@/domain/finals/bracket";
import { periodTemplateSchema, type PeriodTemplate } from "@/domain/finals/templates";
import { finalsConfigSchema, qualifiersFor } from "@/domain/tournament/finals";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";

/*
 * Phase finale pilotée par la table de marque (spec § 5.1, 5.3–5.5). Droits (table
 * `scorekeeper` / `full` ou chargé), tournoi en cours, cohérence des qualifiés et
 * règles de saisie sont vérifiés par les RPC `final_*` (la base fait foi) ; ces actions
 * valident la forme. Le tableau est construit ici (`buildBracket`) depuis la
 * configuration `finals` lue en base, jamais reçue du navigateur.
 */

type Ok = { ok: true };

const uuid = z.string().uuid();
const score = z.number().int().min(0).max(999).nullable();

/** Nombre de caractères comme la base (`char_length`) : un emoji compte pour un. */
const charCount = (s: string) => [...s].length;

/** Motif d'une correction : rogné, null si vide ; au-delà de 500 caractères, INVALID_REASON. */
function reasonOf(reason: string | null | undefined): { ok: true; value: string | null } | ActionFailure {
  const value = (reason ?? "").trim();
  if (charCount(value) > 500) return failure("INVALID_REASON");
  return { ok: true, value: value || null };
}

async function call(rpc: string, args: Record<string, unknown>): Promise<Ok | ActionFailure> {
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc(rpc, args);
  return error ? rpcFailure(error) : { ok: true };
}

/**
 * Qualifie une unité de qualification (`unitId` : groupe fusionné jusqu'à la fin, sinon
 * catégorie ; `p_category_id` de `final_qualify`) : `rankedTeamIds` = qualifiés dans l'ordre
 * du classement préliminaire de l'unité calculé par la table (`qualificationRanking`, équipes
 * forfait exclues), `teamCount` = nombre d'équipes classées non forfait de l'unité vues par
 * la table. L'ordre doit compter
 * exactement `qualifiersFor(finals, teamCount)` équipes (sinon FINALS_INVALID_TEAMS sans
 * appel) ; la base recompte les équipes confirmées ou présentes du planning publié (celles
 * que la table classe) et refuse tout écart.
 */
export async function qualifyCategory(
  tournamentId: string,
  unitId: string,
  rankedTeamIds: string[],
  teamCount: number,
): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({
      tournamentId: uuid,
      unitId: uuid,
      rankedTeamIds: z.array(uuid).max(200),
      teamCount: z.number().int().min(0).max(1000),
    })
    .safeParse({ tournamentId, unitId, rankedTeamIds, teamCount });
  if (!parsed.success || new Set(rankedTeamIds).size !== rankedTeamIds.length) return failure("FINALS_INVALID_TEAMS");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("tournaments").select("finals").eq("id", tournamentId).maybeSingle();
  if (error || !data) return failure("FORBIDDEN");
  const cfg = finalsConfigSchema.safeParse((data as { finals: unknown }).finals);
  if (!cfg.success) return failure("INVALID_SETTINGS");
  const { format } = cfg.data;
  if (format === "none" || format === "custom") return failure("FINALS_FORMAT_UNSUPPORTED");
  const q = qualifiersFor(cfg.data, teamCount);
  if (q < 2 || rankedTeamIds.length !== q) return failure("FINALS_INVALID_TEAMS");
  const plan = buildBracket(format, q, {
    thirdPlace: cfg.data.thirdPlace,
    placementMatches: cfg.data.placementMatches,
  });
  const { error: rpcError } = await supabase.rpc("final_qualify", {
    p_tournament_id: tournamentId,
    p_category_id: unitId,
    p_ranked: rankedTeamIds,
    p_matches: plan,
  });
  return rpcError ? rpcFailure(rpcError) : { ok: true };
}

/** Annule la qualification d'une unité (tableau supprimé) tant qu'aucune période n'est lancée ni saisie. */
export async function cancelQualification(tournamentId: string, unitId: string): Promise<Ok | ActionFailure> {
  if (!uuid.safeParse(tournamentId).success || !uuid.safeParse(unitId).success) return failure("FORBIDDEN");
  return call("final_cancel", { p_tournament_id: tournamentId, p_category_id: unitId });
}

/** Composition d'une rencontre (1 à 6 périodes) tant que sa première période n'est ni lancée ni saisie. */
export async function setMatchPeriods(input: { matchId: string; periods: PeriodTemplate[] }): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({ matchId: uuid, periods: z.array(periodTemplateSchema).min(1).max(6) })
    .safeParse(input);
  if (!parsed.success) return failure("INVALID_FORM");
  return call("final_set_periods", { p_match_id: parsed.data.matchId, p_periods: parsed.data.periods });
}

/**
 * Saisie d'une période : deux scores (mode « score », ou période nulle au point au
 * vainqueur), ou un vainqueur sans score (point au vainqueur) ; tout à null efface la
 * saisie. Jamais deux scores inégaux sans vainqueur (forme refusée sans appel pour un
 * seul score). `reason` : correction d'une rencontre terminée.
 */
export async function savePeriod(input: {
  matchId: string;
  idx: number;
  scoreA: number | null;
  scoreB: number | null;
  winnerSide: "a" | "b" | null;
  reason?: string | null;
}): Promise<Ok | ActionFailure> {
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
  if ((scoreA === null) !== (scoreB === null)) return failure("INVALID_FORM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  return call("final_save_period", {
    p_match_id: matchId,
    p_idx: idx,
    p_score_a: scoreA,
    p_score_b: scoreB,
    p_winner_side: winnerSide,
    p_reason: reason.value,
  });
}

/** Prolongation (règle « prolongation », égalité au cumul) : période suivante de 3 min, mode score. */
export async function addExtraPeriod(matchId: string): Promise<Ok | ActionFailure> {
  if (!uuid.safeParse(matchId).success) return failure("INVALID_FORM");
  return call("final_add_extra", { p_match_id: matchId });
}

/**
 * Termine une rencontre : `winner` = vainqueur désigné par la table en cas d'égalité
 * (mort subite, après prolongation), tirs au but facultatifs (0–99, hors cumul).
 */
export async function finishMatch(input: {
  matchId: string;
  winner: string | null;
  shootoutA?: number | null;
  shootoutB?: number | null;
  reason?: string | null;
}): Promise<Ok | ActionFailure> {
  const shootout = z.number().int().min(0).max(99).nullable();
  const parsed = z
    .object({ matchId: uuid, winner: uuid.nullable(), shootoutA: shootout, shootoutB: shootout })
    .safeParse({ ...input, shootoutA: input.shootoutA ?? null, shootoutB: input.shootoutB ?? null });
  if (!parsed.success) return failure("INVALID_FORM");
  const { matchId, winner, shootoutA, shootoutB } = parsed.data;
  if ((shootoutA === null) !== (shootoutB === null)) return failure("INVALID_FORM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  return call("final_finish", {
    p_match_id: matchId,
    p_winner: winner,
    p_shootout_a: shootoutA,
    p_shootout_b: shootoutB,
    p_reason: reason.value,
  });
}

/**
 * Forfait d'une équipe (l'adversaire gagne). Sur une rencontre déjà gagnée par forfait,
 * le forfait de l'autre équipe = double forfait (correction : motif exigé par la base).
 */
export async function forfeitFinal(input: {
  matchId: string;
  teamId: string;
  reason?: string | null;
}): Promise<Ok | ActionFailure> {
  if (!uuid.safeParse(input.matchId).success || !uuid.safeParse(input.teamId).success) return failure("INVALID_TEAM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  return call("final_forfeit", { p_match_id: input.matchId, p_team_id: input.teamId, p_reason: reason.value });
}

/**
 * Rouvre une rencontre terminée (forfait de la mauvaise équipe, double forfait, résultat à reprendre) :
 * résultat effacé, périodes saisies conservées, équipes retirées des rencontres suivantes (refusé si
 * l'une a commencé). Motif obligatoire (CORRECTION_REASON_REQUIRED sans appel s'il est vide).
 */
export async function reopenFinal(input: { matchId: string; reason: string | null }): Promise<Ok | ActionFailure> {
  if (!uuid.safeParse(input.matchId).success) return failure("INVALID_FORM");
  const reason = reasonOf(input.reason);
  if (!reason.ok) return reason;
  if (reason.value === null) return failure("CORRECTION_REASON_REQUIRED");
  return call("final_reopen", { p_match_id: input.matchId, p_reason: reason.value });
}

/**
 * Lance au chrono une série de périodes (`live_launch_final`) : chaque couple désigne la
 * prochaine période (première non saisie) d'une rencontre prête ; `relaunch` (défaut false)
 * relance explicitement une période déjà lancée et arrêtée (refusé tant qu'elle est en jeu).
 * Durée = la plus longue (calculée en base) ; aucun effet sur le retard du jour.
 */
export async function launchFinalPeriods(
  tournamentId: string,
  dayIndex: number,
  slots: { matchId: string; idx: number; relaunch?: boolean }[],
): Promise<Ok | ActionFailure> {
  const parsed = z
    .object({
      tournamentId: uuid,
      dayIndex: z.number().int().min(0),
      slots: z
        .array(z.object({ matchId: uuid, idx: z.number().int().min(0), relaunch: z.boolean().default(false) }))
        .min(1)
        .max(200),
    })
    .safeParse({ tournamentId, dayIndex, slots });
  if (!parsed.success || new Set(slots.map((s) => s.matchId)).size !== slots.length)
    return failure("LIVE_INVALID_SLOT");
  return call("live_launch_final", {
    p_tournament_id: parsed.data.tournamentId,
    p_day_index: parsed.data.dayIndex,
    p_slots: parsed.data.slots.map((s) => ({ matchId: s.matchId, idx: s.idx, relaunch: s.relaunch })),
  });
}

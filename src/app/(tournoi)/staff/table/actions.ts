"use server";

import { z } from "zod";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { storyRule } from "@/lib/results/table";
import { createServerSupabase } from "@/lib/supabase/server";

const uuid = z.string().uuid();

/**
 * Rupture libre : rencontre créée à la volée par la table (`create_free_match` :
 * droits, bloc libre, équipes d'une même catégorie, la base fait foi). Renvoie
 * l'identifiant de la rencontre, saisie ensuite comme les autres. `requestId` : identifiant de
 * demande gardé d'un essai à l'autre ; un nouvel essai renvoie la rencontre déjà créée.
 */
export async function createFreeMatch(input: {
  tournamentId: string;
  breakId: string;
  workshopId: string;
  teamIds: string[];
  requestId?: string;
}): Promise<{ ok: true; matchId: string } | ActionFailure> {
  const parsed = z
    .object({
      tournamentId: uuid,
      breakId: uuid,
      workshopId: uuid,
      teamIds: z.array(uuid).min(1).max(64),
      requestId: uuid.optional(),
    })
    .safeParse(input);
  if (!parsed.success) return failure("FREE_MATCH_INVALID");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("create_free_match", {
    p_tournament_id: parsed.data.tournamentId,
    p_break_id: parsed.data.breakId,
    p_workshop_id: parsed.data.workshopId,
    p_team_ids: parsed.data.teamIds,
    p_request_id: parsed.data.requestId ?? null,
  });
  if (error) return rpcFailure(error);
  const matchId = uuid.safeParse(data);
  return matchId.success ? { ok: true, matchId: matchId.data } : failure("");
}

/**
 * 11 Story : contrat rempli ou non pour une équipe (table seule, défi activé dans
 * les réglages, sinon STORY_DISABLED). Les points sont calculés ici, jamais reçus
 * du navigateur : barème `contract` de l'atelier 11 Story s'il existe, sinon le
 * barème par défaut (spec § 6.9).
 */
export async function saveStoryResult(input: {
  tournamentId: string;
  teamId: string;
  fulfilled: boolean;
}): Promise<{ ok: true } | ActionFailure> {
  const parsed = z.object({ tournamentId: uuid, teamId: uuid, fulfilled: z.boolean() }).safeParse(input);
  if (!parsed.success) return failure("RESULT_INVALID");
  const supabase = await createServerSupabase();
  const [tournament, workshops] = await Promise.all([
    supabase.from("tournaments").select("settings").eq("id", parsed.data.tournamentId).maybeSingle(),
    supabase.from("workshops").select("id, label, rule").eq("tournament_id", parsed.data.tournamentId),
  ]);
  if (tournament.error || !tournament.data) return failure("FORBIDDEN");
  // Même règle que save_story_result : défi actif sauf réglage explicitement à false.
  if ((tournament.data as { settings?: { storyChallenge?: unknown } }).settings?.storyChallenge === false)
    return failure("STORY_DISABLED");
  if (workshops.error) return rpcFailure(workshops.error);
  const rows = (workshops.data ?? []) as { id: string; label: string; rule: unknown }[];
  const rules = new Map<string, ScoringRule | null>();
  for (const w of rows) {
    const rule = scoringRuleSchema.safeParse(w.rule);
    rules.set(w.id, rule.success ? rule.data : null);
  }
  const rule = storyRule(rows, rules);
  const { error } = await supabase.rpc("save_story_result", {
    p_tournament_id: parsed.data.tournamentId,
    p_team_id: parsed.data.teamId,
    p_fulfilled: parsed.data.fulfilled,
    p_points: parsed.data.fulfilled ? rule.fulfilled : rule.failed,
  });
  return error ? rpcFailure(error) : { ok: true };
}

/** Tirage au sort d'une catégorie : ordre complet enregistré (liste vide : tirage effacé). */
export async function setTieDraw(input: {
  tournamentId: string;
  categoryId: string;
  teamIds: string[];
}): Promise<{ ok: true } | ActionFailure> {
  const parsed = z.object({ tournamentId: uuid, categoryId: uuid, teamIds: z.array(uuid).max(200) }).safeParse(input);
  if (!parsed.success) return failure("INVALID_TEAM");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_tie_draw", {
    p_tournament_id: parsed.data.tournamentId,
    p_category_id: parsed.data.categoryId,
    p_team_ids: parsed.data.teamIds,
  });
  return error ? rpcFailure(error) : { ok: true };
}

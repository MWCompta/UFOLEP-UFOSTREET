import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  computeMatchPoints,
  validateEntries,
  type CoachCard,
  type TeamEntry,
  type TeamPoints,
} from "@/domain/scoring/match-points";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { defaultSettings, tournamentSettingsSchema, type EventType } from "@/domain/tournament/settings";
import type { TournamentStatus } from "@/domain/tournament/status";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { COACH_CARD_VALUES, staffResultsSchema, type StaffResult, type StaffResults } from "./schemas";

/** Saisie d'une équipe : `TeamEntry` + issue du duel des coachs (trace, sans effet de calcul). */
export type EntryInput = TeamEntry & { coachDuelWon?: boolean | null };

export type SaveInput = {
  tournamentId: string;
  matchId: string;
  expectedVersion: number;
  entries: EntryInput[];
  reason?: string;
};

/** Résultat enregistré, montré au staff en cas de conflit (« Résultat modifié entre-temps »). */
export type CurrentResult = Pick<StaffResult, "version" | "enteredBy" | "updatedAt" | "teams">;

export type ActionFailure = { ok: false; code: string; message: string; current?: CurrentResult | null };
export type SaveResult = { ok: true; version: number } | ActionFailure;

/** Ligne de `p_teams` (save_match_result) : champs hors barème à null, pour un rejeu identique. */
export type ResultTeamPayload = {
  teamId: string;
  score: number | null;
  success: boolean | null;
  place: number | null;
  winner: boolean | null;
  forfeit: boolean;
  card: CoachCard | null;
  coachDuelWon: boolean | null;
} & Pick<TeamPoints, "points" | "outcome" | "goalsFor" | "goalsAgainst">;

export type ScoringSettings = { forfeitPoints: number; forfeitScore: number; coachCards: boolean };

export function failure(code: string, extra: Partial<ActionFailure> = {}): ActionFailure {
  return { ok: false, code, message: tournamentErrorMessage(code), ...extra };
}

export function rpcFailure(error: { code?: string; message?: string }): ActionFailure {
  return failure(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"));
}

const uuid = z.string().uuid();
const entrySchema = z.object({
  teamId: uuid,
  score: z.number().int().min(0).max(999).optional(),
  success: z.boolean().optional(),
  place: z.number().int().min(1).max(64).optional(),
  winner: z.boolean().optional(),
  forfeit: z.boolean().optional(),
  card: z.enum(COACH_CARD_VALUES).nullable().optional(),
  coachDuelWon: z.boolean().nullable().optional(),
});
export const saveInputSchema = z.object({
  tournamentId: uuid,
  matchId: uuid,
  expectedVersion: z.number().int().min(0),
  entries: z.array(entrySchema).min(1).max(64),
  reason: z.string().max(500).optional(),
});

/**
 * Charge utile de save_match_result pour une rencontre : équipes remises dans
 * l'ordre de la rencontre, saisie validée (`validateEntries`), points calculés
 * (`computeMatchPoints`). Une équipe forfait ne joue pas de carte.
 */
export function buildResultPayload(
  rule: ScoringRule,
  teamIds: string[],
  entries: EntryInput[],
  settings: ScoringSettings,
): { ok: true; teams: ResultTeamPayload[] } | { ok: false; code: string } {
  const byTeam = new Map(entries.map((e) => [e.teamId, e]));
  if (byTeam.size !== entries.length || entries.length !== teamIds.length || teamIds.some((id) => !byTeam.has(id)))
    return { ok: false, code: "RESULT_TEAMS_MISMATCH" };
  const ordered = teamIds.map((id) => byTeam.get(id) as EntryInput);
  const invalid = validateEntries(rule, ordered);
  if (invalid) return { ok: false, code: invalid };
  if (!settings.coachCards && ordered.some((e) => !e.forfeit && e.card)) return { ok: false, code: "RESULT_INVALID" };

  const clean = ordered.map((e): EntryInput => ({ ...e, card: e.forfeit ? null : (e.card ?? null) }));
  const points = computeMatchPoints(rule, clean, {
    forfeitPoints: settings.forfeitPoints,
    forfeitScore: settings.forfeitScore,
  });
  const played = (e: EntryInput) => !e.forfeit;
  // Duel avec forfait : score fixé par forfeitScore (goalsFor / goalsAgainst), aucun score saisi gardé.
  const scored = rule.type === "versus" && clean.every(played);
  return {
    ok: true,
    teams: clean.map((e, i) => ({
      teamId: e.teamId,
      score: scored ? (e.score ?? null) : null,
      success: (rule.type === "cooperation" || rule.type === "contract") && played(e) ? (e.success ?? null) : null,
      place: rule.type === "ranking" && played(e) ? (e.place ?? null) : null,
      winner: rule.type === "winners" && played(e) ? e.winner === true : null,
      forfeit: e.forfeit === true,
      card: e.card ?? null,
      coachDuelWon: e.card === "coach_duel" ? e.coachDuelWon === true : null,
      points: points[i].points,
      outcome: points[i].outcome,
      goalsFor: points[i].goalsFor,
      goalsAgainst: points[i].goalsAgainst,
    })),
  };
}

// ---------------------------------------------------------------------------
// Lecture du contexte de saisie (droits : la base fait foi)
// ---------------------------------------------------------------------------

export type ResultsContext = {
  staff: StaffResults;
  status: TournamentStatus;
  scoringBy: "table" | "scorers";
  settings: ScoringSettings;
  /** Barème de chaque atelier du tournoi ; null si illisible. */
  rules: Map<string, ScoringRule | null>;
};

/** staff_results (contrôlé), réglages du tournoi (défauts zod) et barèmes des ateliers. */
export async function loadResultsContext(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<{ ok: true; ctx: ResultsContext } | ActionFailure> {
  const [staffRes, tournamentRes, workshopsRes] = await Promise.all([
    supabase.rpc("staff_results", { p_tournament_id: tournamentId }),
    supabase.from("tournaments").select("status, event_type, settings").eq("id", tournamentId).maybeSingle(),
    supabase.from("workshops").select("id, rule").eq("tournament_id", tournamentId),
  ]);
  if (staffRes.error) return rpcFailure(staffRes.error);
  // Brouillon ou planning jamais publié : rien à saisir.
  if (staffRes.data == null) return failure("RESULTS_CLOSED");
  const staff = staffResultsSchema.safeParse(staffRes.data);
  if (!staff.success) return failure("");
  if (tournamentRes.error || !tournamentRes.data) return failure("FORBIDDEN");
  if (workshopsRes.error) return rpcFailure(workshopsRes.error);

  const row = tournamentRes.data as { status: TournamentStatus; event_type: EventType; settings: unknown };
  const parsed = tournamentSettingsSchema.safeParse(row.settings);
  const s = parsed.success ? parsed.data : defaultSettings(row.event_type);
  const rules = new Map<string, ScoringRule | null>();
  for (const w of (workshopsRes.data ?? []) as { id: string; rule: unknown }[]) {
    const rule = scoringRuleSchema.safeParse(w.rule);
    rules.set(w.id, rule.success ? rule.data : null);
  }
  return {
    ok: true,
    ctx: {
      staff: staff.data,
      status: row.status,
      scoringBy: s.scoringBy,
      settings: { forfeitPoints: s.forfeitPoints, forfeitScore: s.forfeitScore, coachCards: s.coachCards },
      rules,
    },
  };
}

function currentOf(staff: StaffResults, matchId: string): CurrentResult | null {
  const r = staff.results.find((x) => x.matchId === matchId);
  return r ? { version: r.version, enteredBy: r.enteredBy, updatedAt: r.updatedAt, teams: r.teams } : null;
}

async function saveWithContext(
  supabase: SupabaseClient,
  ctx: ResultsContext,
  input: z.infer<typeof saveInputSchema>,
): Promise<SaveResult> {
  // Rencontre inconnue : même code que la base.
  const match = ctx.staff.matches.find((m) => m.matchId === input.matchId);
  if (!match) return failure("FORBIDDEN");
  const rule = ctx.rules.get(match.workshopId);
  if (!rule) return failure("RESULT_INVALID");
  const payload = buildResultPayload(rule, match.teamIds, input.entries, ctx.settings);
  if (!payload.ok) return failure(payload.code);

  const { data, error } = await supabase.rpc("save_match_result", {
    p_match_id: input.matchId,
    p_expected_version: input.expectedVersion,
    p_teams: payload.teams,
    p_reason: input.reason?.trim() || null,
  });
  if (error) {
    const fail = rpcFailure(error);
    if (fail.code !== "RESULT_VERSION_CONFLICT") return fail;
    // Conflit : relire le résultat actuel pour l'afficher.
    const again = await loadResultsContext(supabase, input.tournamentId);
    return { ...fail, current: again.ok ? currentOf(again.ctx.staff, input.matchId) : null };
  }
  return { ok: true, version: data as number };
}

/** Saisie ou correction d'un résultat (staff du tournoi ; droits, délai, version : la base fait foi). */
export async function saveResult(supabase: SupabaseClient, input: unknown): Promise<SaveResult> {
  const parsed = saveInputSchema.safeParse(input);
  if (!parsed.success) return failure("RESULT_INVALID");
  const loaded = await loadResultsContext(supabase, parsed.data.tournamentId);
  if (!loaded.ok) return loaded;
  return saveWithContext(supabase, loaded.ctx, parsed.data);
}

/**
 * Forfait de journée : pour chaque duel `versus` à deux équipes parmi `matchIds`
 * (rencontres marquées forfait), enregistre le résultat complet (forfait,
 * adversaire vainqueur forfeitScore–0, ou double forfait si l'adversaire est
 * aussi déclaré forfait). Les autres rencontres gardent le forfait pré-coché
 * pour la saisie des équipes présentes. Un refus (droits de l'accueil seul) est
 * compté, sans erreur.
 */
export async function settleForfeitDuels(
  supabase: SupabaseClient,
  tournamentId: string,
  teamId: string,
  matchIds: string[] | null,
): Promise<{ saved: number; failed: number }> {
  const loaded = await loadResultsContext(supabase, tournamentId);
  if (!loaded.ok) return { saved: 0, failed: matchIds?.length ?? 0 };
  const { ctx } = loaded;
  const ids = matchIds ?? ctx.staff.forfeits.filter((f) => f.teamId === teamId).map((f) => f.matchId);
  const forfeited = new Set(ctx.staff.forfeits.map((f) => `${f.matchId}:${f.teamId}`));
  const done = new Set(ctx.staff.results.map((r) => r.matchId));
  let saved = 0;
  let failed = 0;
  for (const matchId of ids) {
    const m = ctx.staff.matches.find((x) => x.matchId === matchId);
    if (!m || done.has(matchId) || m.teamIds.length !== 2 || !m.teamIds.includes(teamId)) continue;
    if (ctx.rules.get(m.workshopId)?.type !== "versus") continue;
    const r = await saveWithContext(supabase, ctx, {
      tournamentId,
      matchId,
      expectedVersion: 0,
      entries: m.teamIds.map((id) => ({ teamId: id, forfeit: id === teamId || forfeited.has(`${matchId}:${id}`) })),
    });
    if (r.ok) saved++;
    else {
      failed++;
      // Pas le droit de saisir (accueil seul) : inutile d'essayer les autres duels.
      if (r.code === "FORBIDDEN") break;
    }
  }
  return { saved, failed };
}

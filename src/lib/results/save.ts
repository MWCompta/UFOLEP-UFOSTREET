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
import { tournamentSettingsSchema } from "@/domain/tournament/settings";
import type { TournamentStatus } from "@/domain/tournament/status";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import {
  COACH_CARD_VALUES,
  staffMatchOf,
  staffResultIds,
  staffResultOf,
  staffResultsSchema,
  staffSaveSchema,
  type StaffResult,
  type StaffSave,
} from "./schemas";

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

/** Contexte de saisie : `staff` réduit (écriture) ou complet (écran, `loadFullResultsContext`). */
export type ResultsContext<S extends StaffSave = StaffSave> = {
  staff: S;
  status: TournamentStatus;
  scoringBy: "table" | "scorers";
  settings: ScoringSettings;
  /** Barème de chaque atelier du tournoi ; null si illisible. */
  rules: Map<string, ScoringRule | null>;
};

/**
 * Écriture : staff_results contrôlé seulement pour ce qu'il faut (rencontres, forfaits,
 * identifiants des résultats ; le résultat actuel est contrôlé à la demande), réglages du
 * tournoi (défauts zod) et barèmes des ateliers. Limite de calcul des Workers : un contrôle
 * complet d'un gros tournoi coûte plus de 10 ms sur un isolat froid.
 */
export function loadResultsContext(supabase: SupabaseClient, tournamentId: string) {
  return loadContext(supabase, tournamentId, staffSaveSchema);
}

/** Écran de saisie : staff_results contrôlé en entier (résultats, cartes restantes…). */
export function loadFullResultsContext(supabase: SupabaseClient, tournamentId: string) {
  return loadContext(supabase, tournamentId, staffResultsSchema);
}

async function loadContext<S extends StaffSave>(
  supabase: SupabaseClient,
  tournamentId: string,
  schema: z.ZodType<S>,
): Promise<{ ok: true; ctx: ResultsContext<S> } | ActionFailure> {
  const [staffRes, tournamentRes, workshopsRes] = await Promise.all([
    supabase.rpc("staff_results", { p_tournament_id: tournamentId }),
    supabase.from("tournaments").select("status, settings").eq("id", tournamentId).maybeSingle(),
    supabase.from("workshops").select("id, rule").eq("tournament_id", tournamentId),
  ]);
  if (staffRes.error) return rpcFailure(staffRes.error);
  // Brouillon ou planning jamais publié : rien à saisir.
  if (staffRes.data == null) return failure("RESULTS_CLOSED");
  const staff = schema.safeParse(staffRes.data);
  if (!staff.success) return failure("");
  if (tournamentRes.error || !tournamentRes.data) return failure("FORBIDDEN");
  if (workshopsRes.error) return rpcFailure(workshopsRes.error);

  const row = tournamentRes.data as { status: TournamentStatus; settings: unknown };
  // Chemin d'écriture : jamais de points calculés avec des réglages de repli.
  const parsed = tournamentSettingsSchema.safeParse(row.settings);
  if (!parsed.success) return failure("INVALID_SETTINGS");
  const s = parsed.data;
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

function currentOf(staff: StaffSave, matchId: string): CurrentResult | null {
  const r = staffResultOf(staff, matchId);
  if (!r) return null;
  return { version: r.version, enteredBy: r.enteredBy, updatedAt: r.updatedAt, teams: r.teams };
}

async function saveWithContext(
  supabase: SupabaseClient,
  ctx: ResultsContext,
  input: z.infer<typeof saveInputSchema>,
  rpc: "save_match_result" | "correct_closed_match_result" = "save_match_result",
): Promise<SaveResult> {
  // Rencontre inconnue : même code que la base.
  const match = staffMatchOf(ctx.staff, input.matchId);
  if (!match) return failure("FORBIDDEN");
  const rule = ctx.rules.get(match.workshopId);
  if (!rule) return failure("RESULT_INVALID");
  const closed = rpc === "correct_closed_match_result";
  // Correction après la fin : cartes coachs figées. Celles enregistrées (issue du duel des coachs
  // comprise, même null) sont renvoyées exactement, quoi qu'envoie le navigateur : la base compare
  // strictement (CORRECTION_CARDS_LOCKED). Une équipe qui a joué une carte ne peut pas devenir
  // forfait (sa carte serait retirée) : refus de la base.
  const stored = new Map(
    (closed ? (staffResultOf(ctx.staff, input.matchId)?.teams ?? []) : []).map((t) => [t.teamId, t]),
  );
  const entries = closed
    ? input.entries.map((e) => ({ ...e, card: stored.get(e.teamId)?.card ?? null }))
    : input.entries;
  const payload = buildResultPayload(rule, match.teamIds, entries, ctx.settings);
  if (!payload.ok) return failure(payload.code);
  const teams = closed
    ? payload.teams.map((t) => {
        const s = stored.get(t.teamId);
        return { ...t, coachDuelWon: s && s.card === t.card ? s.coachDuelWon : t.coachDuelWon };
      })
    : payload.teams;

  const { data, error } = await supabase.rpc(rpc, {
    p_match_id: input.matchId,
    p_expected_version: input.expectedVersion,
    p_teams: teams,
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
 * Correction avec motif d'une rencontre préliminaire d'un tournoi terminé (spec module 6a § 5.4) :
 * mêmes contrôles et calcul que la saisie, cartes coachs reprises du résultat enregistré (non
 * corrigeables), puis `correct_closed_match_result` (droits, tournoi terminé, verrous : la base fait foi).
 */
export async function correctClosedResult(supabase: SupabaseClient, input: unknown): Promise<SaveResult> {
  const parsed = saveInputSchema.safeParse(input);
  if (!parsed.success) return failure("RESULT_INVALID");
  if (!parsed.data.reason?.trim()) return failure("CORRECTION_REASON_REQUIRED");
  const loaded = await loadResultsContext(supabase, parsed.data.tournamentId);
  if (!loaded.ok) return loaded;
  return saveWithContext(supabase, loaded.ctx, parsed.data, "correct_closed_match_result");
}

/**
 * Forfait de journée : pour chaque duel `versus` à deux équipes parmi `matchIds`
 * (renvoyés par declare_day_forfeit / mark_forfeit), enregistre le résultat complet :
 * - rencontre sans résultat : forfait, adversaire vainqueur forfeitScore–0, ou double
 *   forfait si l'adversaire est aussi déclaré forfait ;
 * - rencontre à venir déjà gagnée par cette équipe sur forfait de l'adversaire (double
 *   forfait déclaré en deux fois, spec § 6.12.2) : réenregistrée en double forfait sur la
 *   version lue (rencontre pas commencée : dans le délai, sans motif ; correction tracée).
 * Les autres rencontres gardent le forfait pré-coché pour la saisie des équipes
 * présentes. Un refus (droits de l'accueil seul) est compté, sans erreur. Un duel sur
 * un atelier fermé (WORKSHOP_CLOSED) est compté à part (`closed`) : il n'est pas en
 * échec (rien à saisir tant que l'atelier reste fermé ; à sa réouverture, il garde le
 * forfait pré-coché).
 */
const SETTLE_STOP_CODES = new Set(["FORBIDDEN", "RESULTS_CLOSED", "INVALID_SETTINGS", "inconnue", ""]);

export async function settleForfeitDuels(
  supabase: SupabaseClient,
  tournamentId: string,
  teamId: string,
  matchIds: string[],
): Promise<{ saved: number; failed: number; closed: number }> {
  const loaded = await loadResultsContext(supabase, tournamentId);
  if (!loaded.ok) return { saved: 0, failed: matchIds.length, closed: 0 };
  const { ctx } = loaded;
  const forfeited = new Set(ctx.staff.forfeits.map((f) => `${f.matchId}:${f.teamId}`));
  const done = staffResultIds(ctx.staff);
  let saved = 0;
  let failed = 0;
  let closed = 0;
  for (const matchId of matchIds) {
    const m = staffMatchOf(ctx.staff, matchId);
    if (!m || m.teamIds.length !== 2 || !m.teamIds.includes(teamId)) continue;
    if (ctx.rules.get(m.workshopId)?.type !== "versus") continue;
    let expectedVersion = 0;
    let entries: EntryInput[];
    if (done.has(matchId)) {
      // Seul cas repris : cette équipe vainqueur sur forfait de l'adversaire.
      const stored = staffResultOf(ctx.staff, matchId);
      const mine = stored?.teams.find((t) => t.teamId === teamId);
      const other = stored?.teams.find((t) => t.teamId !== teamId);
      if (!stored || !mine || mine.forfeit || !other?.forfeit) continue;
      expectedVersion = stored.version;
      entries = m.teamIds.map((id) => ({ teamId: id, forfeit: true }));
    } else {
      entries = m.teamIds.map((id) => ({ teamId: id, forfeit: id === teamId || forfeited.has(`${matchId}:${id}`) }));
    }
    const r = await saveWithContext(supabase, ctx, { tournamentId, matchId, expectedVersion, entries });
    if (r.ok) saved++;
    else if (r.code === "WORKSHOP_CLOSED") closed++;
    else {
      failed++;
      // Refus qui vaudrait pour tous les duels (accueil seul, saisie fermée, base injoignable) : arrêt.
      if (SETTLE_STOP_CODES.has(r.code)) break;
    }
  }
  return { saved, failed, closed };
}

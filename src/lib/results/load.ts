import "server-only";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { tournamentSettingsSchema } from "@/domain/tournament/settings";
import type { TournamentStatus } from "@/domain/tournament/status";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildEntryMatches, type EntryMatch } from "./entries";
import { failure, loadFullResultsContext, type ActionFailure, type ResultsContext } from "./save";
import { fullPublishedScheduleSchema } from "./schemas";

export { arrangeMatches, buildEntryMatches, type EntryMatch, type EntryTeam } from "./entries";

export type EntryPage = {
  status: TournamentStatus;
  scoringBy: "table" | "scorers";
  settings: ResultsContext["settings"];
  snapshot: PublishedSnapshot;
  matches: EntryMatch[];
};

/** Données de l'écran de saisie d'un tournoi (staff du tournoi ; la base fait foi). */
export async function loadEntryPage(tournamentId: string): Promise<{ ok: true; page: EntryPage } | ActionFailure> {
  const supabase = await createServerSupabase();
  const [loaded, schedule] = await Promise.all([
    loadFullResultsContext(supabase, tournamentId),
    supabase.rpc("staff_schedule", { p_tournament_id: tournamentId }),
  ]);
  if (!loaded.ok) return loaded;
  if (schedule.error || schedule.data == null) return failure("RESULTS_CLOSED");
  const parsed = fullPublishedScheduleSchema.safeParse(schedule.data);
  if (!parsed.success) return failure("");
  const snapshot = parsed.data.snapshot;
  return {
    ok: true,
    page: {
      status: loaded.ctx.status,
      scoringBy: loaded.ctx.scoringBy,
      settings: loaded.ctx.settings,
      snapshot,
      matches: buildEntryMatches(snapshot, loaded.ctx),
    },
  };
}

export type TablePage = {
  status: TournamentStatus;
  /** Adresse publique (lecture du déroulé en direct, `public_live`). */
  slug: string;
  settings: ResultsContext["settings"] & { storyChallenge: boolean };
  snapshot: PublishedSnapshot;
  /** Barème de chaque atelier ; null si illisible. */
  rules: Record<string, ScoringRule | null>;
};

/**
 * Données fixes de la table de marque (planning publié, réglages, barèmes). Les
 * résultats (staff_results) sont lus par le navigateur, puis toutes les 10 s :
 * aucun calcul de classement ni contrôle des résultats côté serveur.
 */
export async function loadTablePage(tournamentId: string): Promise<{ ok: true; page: TablePage } | ActionFailure> {
  const supabase = await createServerSupabase();
  const [schedule, tournament, workshops] = await Promise.all([
    supabase.rpc("staff_schedule", { p_tournament_id: tournamentId }),
    supabase.from("tournaments").select("status, settings, slug").eq("id", tournamentId).maybeSingle(),
    supabase.from("workshops").select("id, rule").eq("tournament_id", tournamentId),
  ]);
  if (tournament.error || !tournament.data) return failure("FORBIDDEN");
  if (schedule.error || schedule.data == null) return failure("RESULTS_CLOSED");
  if (workshops.error) return failure("");
  const parsed = fullPublishedScheduleSchema.safeParse(schedule.data);
  if (!parsed.success) return failure("");
  const row = tournament.data as { status: TournamentStatus; settings: unknown; slug: string };
  const settings = tournamentSettingsSchema.safeParse(row.settings);
  if (!settings.success) return failure("INVALID_SETTINGS");
  const s = settings.data;
  const rules: Record<string, ScoringRule | null> = {};
  for (const w of (workshops.data ?? []) as { id: string; rule: unknown }[]) {
    const rule = scoringRuleSchema.safeParse(w.rule);
    rules[w.id] = rule.success ? rule.data : null;
  }
  return {
    ok: true,
    page: {
      status: row.status,
      slug: row.slug,
      settings: {
        forfeitPoints: s.forfeitPoints,
        forfeitScore: s.forfeitScore,
        coachCards: s.coachCards,
        storyChallenge: s.storyChallenge,
      },
      snapshot: parsed.data.snapshot,
      rules,
    },
  };
}

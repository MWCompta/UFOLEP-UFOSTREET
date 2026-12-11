import "server-only";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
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

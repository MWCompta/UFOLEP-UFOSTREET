import "server-only";
import { shiftSnapshot } from "@/domain/live/shift";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { tournamentSettingsSchema } from "@/domain/tournament/settings";
import { DEFAULT_FINALS, finalsConfigSchema, type FinalsConfig } from "@/domain/tournament/finals";
import type { TournamentStatus } from "@/domain/tournament/status";
import { publicLiveSchema } from "@/lib/live/schemas";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildEntryMatches, type EntryMatch } from "./entries";
import { failure, loadFullResultsContext, type ActionFailure, type ResultsContext } from "./save";
import { fullPublishedScheduleSchema } from "./schemas";

export { arrangeMatches, buildEntryMatches, type EntryMatch, type EntryTeam } from "./entries";

export type EntryPage = {
  status: TournamentStatus;
  scoringBy: "table" | "scorers";
  settings: ResultsContext["settings"];
  /** Adresse publique (chrono en direct, `public_live`). */
  slug: string;
  /** Planning publié décalé du retard du jour (horaires, délais, tour en cours). */
  snapshot: PublishedSnapshot;
  /** Ateliers fermés : rencontres marquées, saisie masquée. */
  closedWorkshopIds: string[];
  matches: EntryMatch[];
};

/**
 * Planning publié vu au moment de la lecture du déroulé (`public_live`) : décalé du
 * retard de chaque jour, avec les ateliers fermés. Déroulé illisible : planning tel
 * quel (la base applique quand même retards et fermetures à l'enregistrement).
 */
export function applyLive(
  snapshot: PublishedSnapshot,
  liveData: unknown,
): { snapshot: PublishedSnapshot; closedWorkshopIds: string[] } {
  const live = publicLiveSchema.safeParse(liveData);
  if (!live.success) return { snapshot, closedWorkshopIds: [] };
  return { snapshot: shiftSnapshot(snapshot, live.data.delays), closedWorkshopIds: live.data.closedWorkshopIds };
}

/** Données de l'écran de saisie d'un tournoi (staff du tournoi ; la base fait foi). */
export async function loadEntryPage(tournamentId: string): Promise<{ ok: true; page: EntryPage } | ActionFailure> {
  const supabase = await createServerSupabase();
  // Déroulé en direct (retards, fermetures) lu en parallèle, par l'adresse publique du tournoi.
  const liveRead = (async () => {
    const { data } = await supabase.from("tournaments").select("slug").eq("id", tournamentId).maybeSingle();
    const slug = (data as { slug?: string } | null)?.slug ?? null;
    if (!slug) return { slug: "", live: null };
    const live = await supabase.rpc("public_live", { p_slug: slug });
    return { slug, live: live.error ? null : (live.data as unknown) };
  })();
  const [loaded, schedule, read] = await Promise.all([
    loadFullResultsContext(supabase, tournamentId),
    supabase.rpc("staff_schedule", { p_tournament_id: tournamentId }),
    liveRead,
  ]);
  if (!loaded.ok) return loaded;
  if (schedule.error || schedule.data == null) return failure("RESULTS_CLOSED");
  const parsed = fullPublishedScheduleSchema.safeParse(schedule.data);
  if (!parsed.success) return failure("");
  const { snapshot, closedWorkshopIds } = applyLive(parsed.data.snapshot, read.live);
  return {
    ok: true,
    page: {
      status: loaded.ctx.status,
      scoringBy: loaded.ctx.scoringBy,
      settings: loaded.ctx.settings,
      slug: read.slug,
      snapshot,
      closedWorkshopIds,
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
  /** Phase finale du tournoi (format, règle d'égalité) ; défauts si la configuration est illisible. */
  finals: FinalsConfig;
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
    supabase.from("tournaments").select("status, settings, slug, finals").eq("id", tournamentId).maybeSingle(),
    supabase.from("workshops").select("id, rule").eq("tournament_id", tournamentId),
  ]);
  if (tournament.error || !tournament.data) return failure("FORBIDDEN");
  if (schedule.error || schedule.data == null) return failure("RESULTS_CLOSED");
  if (workshops.error) return failure("");
  const parsed = fullPublishedScheduleSchema.safeParse(schedule.data);
  if (!parsed.success) return failure("");
  const row = tournament.data as { status: TournamentStatus; settings: unknown; slug: string; finals: unknown };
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
      finals: (() => {
        const finals = finalsConfigSchema.safeParse(row.finals);
        return finals.success ? finals.data : DEFAULT_FINALS;
      })(),
    },
  };
}

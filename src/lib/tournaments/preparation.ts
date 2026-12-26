import type { SupabaseClient } from "@supabase/supabase-js";
import type { TournamentRow } from "@/lib/tournaments/access";

/** Étape du parcours de préparation d'un tournoi (onglet où la faire). */
export type PrepStep = {
  key: "categories" | "workshops" | "format" | "registration" | "schedule";
  label: string;
  href: string;
  done: boolean;
};

/** Faits nécessaires au parcours, lus en base (un tournoi ou un lot). */
export type PrepFacts = { categories: number; workshops: number; scheduleDone: boolean };

type PrepTournament = Pick<TournamentRow, "id" | "finalsValid" | "settingsValid"> & {
  settings: { configured: Pick<TournamentRow["settings"]["configured"], "format" | "registration"> };
};

/** Les 5 étapes, dans l'ordre du parcours (fonction pure). */
export function prepSteps(t: PrepTournament, facts: PrepFacts): PrepStep[] {
  const href = (tab: string) => `/espace/tournois/${t.id}/${tab}`;
  return [
    { key: "categories", label: "Catégories", href: href("categories"), done: facts.categories >= 1 },
    { key: "workshops", label: "Ateliers", href: href("ateliers"), done: facts.workshops >= 1 },
    { key: "format", label: "Format", href: href("format"), done: t.finalsValid && t.settings.configured.format },
    {
      key: "registration",
      label: "Inscriptions",
      href: href("inscriptions"),
      done: t.settingsValid && t.settings.configured.registration,
    },
    { key: "schedule", label: "Planning publié", href: href("planning"), done: facts.scheduleDone },
  ];
}

/** Première étape à faire, ou null quand tout est fait. */
export function nextStep(steps: PrepStep[]): PrepStep | null {
  return steps.find((s) => !s.done) ?? null;
}

/** Parcours de préparation d'un tournoi : trois comptages en parallèle (sans charger les lignes). */
export async function loadPreparation(supabase: SupabaseClient, tournament: TournamentRow): Promise<PrepStep[]> {
  const id = tournament.id;
  const [categories, workshops, publishedSchedule] = await Promise.all([
    supabase.from("tournament_categories").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    supabase.from("workshops").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    // Planning en ligne : instantané publié présent (sans le charger).
    supabase
      .from("schedules")
      .select("tournament_id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .not("published_snapshot", "is", null),
  ]);
  return prepSteps(tournament, {
    categories: categories.count ?? 0,
    workshops: workshops.count ?? 0,
    scheduleDone: (publishedSchedule.count ?? 0) >= 1,
  });
}

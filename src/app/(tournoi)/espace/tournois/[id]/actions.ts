"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { TournamentSettings } from "@/domain/tournament/settings";
import { canTransition, manualStatusTargets } from "@/domain/tournament/status";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { failure, type ActionFailure } from "@/lib/results/save";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { statusFormSchema, tournamentDetailsSchema } from "@/lib/tournaments/forms";
import { mergeSettings } from "@/lib/tournaments/merge-settings";
import { createServerSupabase } from "@/lib/supabase/server";

export type ActionResult = { ok: true } | ActionFailure;

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function failureCode(error: { code?: string; message?: string }): string {
  const code = rpcErrorCode(error);
  if (code) return code;
  return error.code === "42501" ? "FORBIDDEN" : "inconnue";
}

export async function updateTournamentInfos(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/infos`;
  // Tournoi archivé : en lecture seule (formulaire désactivé ; refus ici aussi).
  if (tournament.status === "archived") redirect(`${back}?erreur=ARCHIVED`);

  const parsed = tournamentDetailsSchema.safeParse({
    name: str(formData, "name"),
    eventType: str(formData, "eventType"),
    startsOn: str(formData, "startsOn"),
    endsOn: str(formData, "endsOn"),
    location: str(formData, "location"),
    description: str(formData, "description"),
    nationalQualifier: formData.get("nationalQualifier") ?? undefined,
  });
  if (!parsed.success) redirect(`${back}?erreur=INVALID_FORM`);
  const v = parsed.data;

  // Option « qualifiant » : réglages réécrits seulement si la réponse change. La base refuse
  // « non » tant qu'une qualification nationale est confirmée (QUALIFICATIONS_EXIST).
  let settings: TournamentSettings | undefined;
  if (v.nationalQualifier !== undefined && v.nationalQualifier !== tournament.settings.nationalQualifier) {
    const merged = mergeSettings(tournament, { nationalQualifier: v.nationalQualifier });
    if (!merged.ok) redirect(`${back}?erreur=${merged.code}`);
    settings = merged.settings;
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({
      name: v.name,
      event_type: v.eventType,
      starts_on: v.startsOn,
      ends_on: v.endsOn,
      location: v.location,
      description: v.description,
      ...(settings && { settings }),
    })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(failureCode(error))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath("/espace/tournois", "layout");
  redirect(`${back}?ok=1`);
}

export async function changeTournamentStatus(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const back = `/espace/tournois/${tournament.id}/infos`;

  const target = statusFormSchema.safeParse(str(formData, "status"));
  if (!target.success) redirect(`${back}?erreur=INVALID_STATUS`);
  // « Archivé » : seulement par « Archiver le tournoi » (onglet Résultats, confirmation).
  if (!manualStatusTargets(tournament.status).includes(target.data)) {
    redirect(`${back}?erreur=INVALID_STATUS_TRANSITION`);
  }

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: target.data })
    .eq("id", tournament.id)
    .select("id");
  if (error) redirect(`${back}?erreur=${encodeURIComponent(failureCode(error))}`);
  if (!data || data.length === 0) redirect(`${back}?erreur=FORBIDDEN`);
  revalidatePath("/espace/tournois", "layout");
  redirect(`${back}?ok=1`);
}

/**
 * « Terminer le tournoi / voir les résultats » : « En cours » → « Terminé », puis l'onglet Résultats.
 * Rien n'est exigé des résultats (spec module 6a § 5.0) ; rend une erreur seulement en cas de refus.
 */
export async function finishTournament(tournamentId: string): Promise<ActionResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!canTransition(tournament.status, "finished")) return failure("INVALID_STATUS_TRANSITION");

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: "finished" })
    .eq("id", tournament.id)
    .select("id");
  if (error) return failure(failureCode(error));
  if (!data || data.length === 0) return failure("FORBIDDEN");
  revalidatePath("/espace/tournois", "layout");
  redirect(`/espace/tournois/${tournament.id}/resultats`);
}

/**
 * « Archiver le tournoi » (module 6c) : chargé du tournoi ou architecte, tournoi terminé, même si
 * l'archivage automatique est suspendu. La base révoque les accès staff.
 */
export async function archiveTournament(tournamentId: string): Promise<ActionResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!canTransition(tournament.status, "archived")) return failure("INVALID_STATUS_TRANSITION");

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("archive_tournament", { p_tournament_id: tournament.id });
  if (error) return failure(failureCode(error));
  revalidatePath("/espace/tournois", "layout");
  return { ok: true };
}

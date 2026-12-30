"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { sameConfirmName } from "@/domain/tournament/confirm-name";
import type { TournamentSettings } from "@/domain/tournament/settings";
import { canTransition, manualStatusTargets } from "@/domain/tournament/status";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { storeTrophies } from "@/lib/gamification/store";
import { failure, type ActionFailure } from "@/lib/results/save";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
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
 * Les trophées sont enregistrés d'abord ; leur échec ne bloque pas la clôture : l'onglet Résultats
 * l'annonce et « Recalculer les trophées » relance l'écriture (spec module 8 § 8).
 */
export async function finishTournament(tournamentId: string): Promise<ActionResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!canTransition(tournament.status, "finished")) return failure("INVALID_STATUS_TRANSITION");
  const trophies = await storeTrophies(tournament.id, tournament.slug);

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("tournaments")
    .update({ status: "finished" })
    .eq("id", tournament.id)
    .select("id");
  if (error) return failure(failureCode(error));
  if (!data || data.length === 0) return failure("FORBIDDEN");
  revalidatePath("/espace/tournois", "layout");
  redirect(`/espace/tournois/${tournament.id}/resultats${trophies.ok ? "" : "?erreur=TROPHIES_FAILED"}`);
}

/**
 * « Recalculer les trophées » : relance l'écriture après une correction dont elle avait échoué
 * (spec module 8 § 8). Tournoi terminé seulement : archivé, il garde ses trophées.
 */
export async function recomputeTrophies(tournamentId: string): Promise<ActionResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (tournament.status === "archived") return failure("ARCHIVED");
  if (tournament.status !== "finished") return failure("INVALID_STATUS");
  const trophies = await storeTrophies(tournament.id, tournament.slug);
  return trophies.ok ? { ok: true } : failure("TROPHIES_RECOMPUTE_FAILED");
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

/**
 * Efface le dossier du tournoi dans le bucket (best-effort : n'échoue jamais). Clé de service : une
 * fois le tournoi supprimé, la base ne reconnaît plus le chargé comme gestionnaire de ce dossier.
 * À n'appeler qu'après la suppression effective du tournoi.
 */
async function removeTournamentFiles(tournamentId: string) {
  try {
    const bucket = createAdminSupabase().storage.from("tournament-assets");
    const { data, error } = await bucket.list(tournamentId, { limit: 1000 });
    if (error) throw error;
    if (!data || data.length === 0) return;
    const removed = await bucket.remove(data.map((f) => `${tournamentId}/${f.name}`));
    if (removed.error) throw removed.error;
  } catch (error) {
    console.error("Impossible de supprimer les fichiers du tournoi", tournamentId, error);
  }
}

/**
 * Suppression d'un tournoi qui n'a pas commencé (la base fait foi : TOURNAMENT_STARTED), confirmée
 * en retapant son nom. Équipes, joueur·ses, etc. partent en cascade. Rend une réponse seulement en
 * cas de refus.
 */
export async function deleteTournament(
  tournamentId: string,
  confirmName: string,
): Promise<{ ok: false; message: string }> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!sameConfirmName(confirmName, tournament.name)) return { ok: false, message: "Le nom saisi ne correspond pas." };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from("tournaments").delete().eq("id", tournament.id).select("id");
  if (error) return { ok: false, message: tournamentErrorMessage(failureCode(error)) };
  if (!data || data.length === 0) return { ok: false, message: tournamentErrorMessage("FORBIDDEN") };

  await removeTournamentFiles(tournament.id);
  revalidatePath(`/t/${tournament.slug}`, "layout");
  revalidatePath("/");
  revalidatePath("/espace/tournois", "layout");
  redirect("/espace?supprime=1");
}

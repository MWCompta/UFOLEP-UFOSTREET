"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { hasImageSignature } from "@/lib/admin/logo";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { sitePlanExtension } from "@/lib/site-plan/image";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

export type PlanResult = { ok: true } | { ok: false; message: string };

const uuid = z.string().uuid();
const GENERIC = "Enregistrement impossible, réessayez.";

function fail(error: { code?: string; message?: string } | null): PlanResult {
  const code = rpcErrorCode(error);
  return { ok: false, message: code ? tournamentErrorMessage(code) : GENERIC };
}

function refresh(tournamentId: string) {
  revalidatePath(`/espace/tournois/${tournamentId}/plan`);
}

export async function uploadSitePlan(formData: FormData): Promise<PlanResult> {
  const { tournament } = await requireTournamentManager(String(formData.get("id") ?? ""));
  const file = formData.get("image");
  if (!(file instanceof File)) return { ok: false, message: "Choisissez une image." };
  const ext = sitePlanExtension(file);
  if (!ext) return { ok: false, message: "Image refusée : PNG, JPEG ou WebP, 2 Mo maximum." };
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!hasImageSignature(head, file.type))
    return { ok: false, message: "Le contenu du fichier n'est pas une image valide." };

  const supabase = await createServerSupabase();
  const bucket = supabase.storage.from("tournament-assets");
  const path = `${tournament.id}/plan-${Date.now()}.${ext}`;
  const { error: uploadError } = await bucket.upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return { ok: false, message: "Envoi de l'image impossible, réessayez." };

  const { data: before } = await supabase
    .from("tournaments")
    .select("site_plan_path")
    .eq("id", tournament.id)
    .maybeSingle();
  const { error } = await supabase.rpc("set_site_plan", { p_tournament_id: tournament.id, p_path: path });
  if (error) {
    const { error: removeError } = await bucket.remove([path]);
    if (removeError) console.error("Impossible de supprimer le plan orphelin", path, removeError);
    return fail(error);
  }
  const previous = before?.site_plan_path;
  if (previous && previous !== path && previous.startsWith(`${tournament.id}/`)) {
    const { error: removeError } = await bucket.remove([previous]);
    if (removeError) console.error("Impossible de supprimer l'ancien plan", previous, removeError);
  }
  refresh(tournament.id);
  return { ok: true };
}

export async function removeSitePlan(tournamentId: string): Promise<PlanResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  const supabase = await createServerSupabase();
  const { data: before } = await supabase
    .from("tournaments")
    .select("site_plan_path")
    .eq("id", tournament.id)
    .maybeSingle();
  const { error } = await supabase.rpc("set_site_plan", { p_tournament_id: tournament.id, p_path: null });
  if (error) return fail(error);
  const previous = before?.site_plan_path;
  if (previous && previous.startsWith(`${tournament.id}/`)) {
    const { error: removeError } = await supabase.storage.from("tournament-assets").remove([previous]);
    if (removeError) console.error("Impossible de supprimer le plan", previous, removeError);
  }
  refresh(tournament.id);
  return { ok: true };
}

async function setPosition(
  tournamentId: string,
  workshopId: string,
  x: number | null,
  y: number | null,
): Promise<PlanResult> {
  const { tournament } = await requireTournamentManager(tournamentId);
  if (!uuid.safeParse(workshopId).success) return { ok: false, message: "Atelier inconnu." };
  const supabase = await createServerSupabase();
  // L'atelier doit appartenir à ce tournoi (la base ne vérifie que le droit sur son propre tournoi).
  const { data: workshop } = await supabase
    .from("workshops")
    .select("id")
    .eq("id", workshopId)
    .eq("tournament_id", tournament.id)
    .maybeSingle();
  if (!workshop) return { ok: false, message: "Atelier inconnu." };
  const { error } = await supabase.rpc("set_workshop_plan_position", { p_workshop_id: workshopId, p_x: x, p_y: y });
  if (error) return fail(error);
  refresh(tournament.id);
  return { ok: true };
}

export async function placeWorkshop(
  tournamentId: string,
  workshopId: string,
  x: number,
  y: number,
): Promise<PlanResult> {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
    return { ok: false, message: tournamentErrorMessage("PLAN_POSITION_INVALID") };
  }
  return setPosition(tournamentId, workshopId, x, y);
}

export async function unplaceWorkshop(tournamentId: string, workshopId: string): Promise<PlanResult> {
  return setPosition(tournamentId, workshopId, null, null);
}

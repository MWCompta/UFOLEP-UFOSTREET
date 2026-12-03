"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { UFOSTREET_DEFAULT_RULES, scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { ruleFromFields } from "@/lib/admin/forms";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { defaultInRotation, workshopWriteErrorCode } from "@/lib/tournaments/workshop-rules";
import { applyDurationSchema, customActivityFormSchema, workshopFormSchema } from "@/lib/tournaments/forms";
import { createServerSupabase } from "@/lib/supabase/server";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");
const uuid = z.string().uuid();

function done(tournamentId: string, query: string): never {
  revalidatePath(`/espace/tournois/${tournamentId}/ateliers`);
  revalidatePath(`/espace/tournois/${tournamentId}`, "layout");
  redirect(`/espace/tournois/${tournamentId}/ateliers?${query}`);
}

function failure(tournamentId: string, error: { code?: string; message?: string }): never {
  const business = rpcErrorCode(error);
  let code = business;
  if (!code) code = workshopWriteErrorCode(error) ?? "inconnue";
  return done(tournamentId, `erreur=${encodeURIComponent(code)}`);
}

async function nextSortOrder(tournamentId: string): Promise<number> {
  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("workshops")
    .select("sort_order")
    .eq("tournament_id", tournamentId)
    .order("sort_order", { ascending: false })
    .limit(1);
  return (data?.[0]?.sort_order ?? 0) + 1;
}

/** Ajoute un atelier pré-rempli depuis une activité du catalogue. */
export async function addWorkshop(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const activityId = uuid.safeParse(str(formData, "activityId"));
  if (!activityId.success) done(tournament.id, "erreur=ACTIVITY_NOT_AVAILABLE");

  const supabase = await createServerSupabase();
  const { data: activity } = await supabase
    .from("activities")
    .select("id, name, family_id, default_rule")
    .eq("id", activityId.data)
    .maybeSingle();
  if (!activity) done(tournament.id, "erreur=ACTIVITY_NOT_AVAILABLE");
  const rule = scoringRuleSchema.safeParse(activity.default_rule);
  if (!rule.success) done(tournament.id, "erreur=INVALID_WORKSHOP");

  const { error } = await supabase.from("workshops").insert({
    tournament_id: tournament.id,
    activity_id: activity.id,
    label: activity.name.slice(0, 80),
    rule: rule.data,
    duration_minutes: tournament.settings.defaultDurationMinutes,
    in_rotation: defaultInRotation(activity.family_id, rule.data),
    sort_order: await nextSortOrder(tournament.id),
  });
  if (error) failure(tournament.id, error);
  done(tournament.id, "ok=1");
}

export async function updateWorkshop(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const workshopId = uuid.safeParse(str(formData, "workshopId"));
  if (!workshopId.success) done(tournament.id, "erreur=WORKSHOP_NOT_FOUND");
  const parsed = workshopFormSchema.safeParse({
    label: str(formData, "label"),
    locationLabel: str(formData, "locationLabel"),
    educators: str(formData, "educators"),
    durationMinutes: str(formData, "durationMinutes"),
    rule: ruleFromFields((n) => str(formData, n)),
    inRotation: formData.get("inRotation") === "on",
  });
  if (!parsed.success) done(tournament.id, "erreur=INVALID_WORKSHOP");
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("workshops")
    .update({
      label: v.label,
      location_label: v.locationLabel,
      educators: v.educators,
      duration_minutes: v.durationMinutes,
      rule: v.rule,
      in_rotation: v.inRotation,
    })
    .eq("id", workshopId.data)
    .eq("tournament_id", tournament.id)
    .select("id");
  if (error) failure(tournament.id, error);
  if (!data || data.length === 0) done(tournament.id, "erreur=WORKSHOP_NOT_FOUND");
  done(tournament.id, "ok=1");
}

export async function deleteWorkshop(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const workshopId = uuid.safeParse(str(formData, "workshopId"));
  if (!workshopId.success) done(tournament.id, "erreur=WORKSHOP_NOT_FOUND");
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("workshops")
    .delete()
    .eq("id", workshopId.data)
    .eq("tournament_id", tournament.id);
  if (error) failure(tournament.id, error);
  done(tournament.id, "ok=1");
}

/** Monte ou descend un atelier en échangeant son sort_order avec son voisin. */
export async function moveWorkshop(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const workshopId = uuid.safeParse(str(formData, "workshopId"));
  const direction = z.enum(["up", "down"]).safeParse(str(formData, "direction"));
  if (!workshopId.success || !direction.success) done(tournament.id, "erreur=WORKSHOP_NOT_FOUND");

  const supabase = await createServerSupabase();
  const { data } = await supabase
    .from("workshops")
    .select("id, sort_order")
    .eq("tournament_id", tournament.id)
    .order("sort_order")
    .order("id");
  const list = data ?? [];
  const i = list.findIndex((w) => w.id === workshopId.data);
  if (i < 0) done(tournament.id, "erreur=WORKSHOP_NOT_FOUND");
  const j = direction.data === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= list.length) done(tournament.id, "ok=1");

  // Renumérotation par position : robuste même si des sort_order étaient égaux.
  const order = list.map((w) => w.id);
  [order[i], order[j]] = [order[j], order[i]];
  const changes = order
    .map((wid, pos) => ({ wid, pos: pos + 1 }))
    .filter(({ wid, pos }) => list.find((w) => w.id === wid)?.sort_order !== pos);
  for (const { wid, pos } of changes) {
    const { error } = await supabase
      .from("workshops")
      .update({ sort_order: pos })
      .eq("id", wid)
      .eq("tournament_id", tournament.id);
    if (error) failure(tournament.id, error);
  }
  done(tournament.id, "ok=1");
}

/** Crée une activité propre au comité du tournoi, puis l'ajoute comme atelier. */
export async function createCustomActivity(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const parsed = customActivityFormSchema.safeParse({
    familyId: str(formData, "familyId"),
    name: str(formData, "name"),
    durationMinutes: str(formData, "durationMinutes"),
  });
  if (!parsed.success) done(tournament.id, "erreur=INVALID_FORM");
  const v = parsed.data;

  const defaults = UFOSTREET_DEFAULT_RULES;
  const rule: ScoringRule =
    v.familyId === "rupture" ? defaults.winners : v.familyId === "social" ? defaults.contract : defaults.versus;

  const supabase = await createServerSupabase();
  const { data: activity, error } = await supabase
    .from("activities")
    .insert({
      program_id: tournament.program_id,
      committee_id: tournament.committee_id,
      family_id: v.familyId,
      name: v.name,
      default_rule: rule,
      default_duration_minutes: v.durationMinutes,
    })
    .select("id")
    .single();
  if (error || !activity) failure(tournament.id, error ?? {});

  const { error: workshopError } = await supabase.from("workshops").insert({
    tournament_id: tournament.id,
    activity_id: activity.id,
    label: v.name.slice(0, 80),
    rule,
    duration_minutes: v.durationMinutes,
    in_rotation: defaultInRotation(v.familyId, rule),
    sort_order: await nextSortOrder(tournament.id),
  });
  if (workshopError) failure(tournament.id, workshopError);
  done(tournament.id, "ok=1");
}

/** Applique la même durée à tous les ateliers du tournoi. */
export async function applyDurationToAll(formData: FormData) {
  const { tournament } = await requireTournamentManager(str(formData, "id"));
  const parsed = applyDurationSchema.safeParse({ durationMinutes: str(formData, "durationMinutes") });
  if (!parsed.success) done(tournament.id, "erreur=INVALID_WORKSHOP");
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("workshops")
    .update({ duration_minutes: parsed.data.durationMinutes })
    .eq("tournament_id", tournament.id);
  if (error) failure(tournament.id, error);
  done(tournament.id, "ok=1");
}

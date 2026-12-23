"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { PlayGroup } from "@/domain/schedule/groups";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { getSessionUser } from "@/lib/auth/session";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { customCategoryFormSchema } from "@/lib/tournaments/forms";
import { createServerSupabase } from "@/lib/supabase/server";

export type PlayGroupsResult = { ok: true } | { ok: false; code: string; message: string };

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function done(tournamentId: string, query: string): never {
  revalidatePath(`/espace/tournois/${tournamentId}/categories`);
  revalidatePath(`/espace/tournois/${tournamentId}`, "layout");
  redirect(`/espace/tournois/${tournamentId}/categories?${query}`);
}

function failureCode(error: { code?: string }): string {
  // 23503 : catégorie encore référencée par une équipe ou une rencontre du planning.
  if (error.code === "23503") return "CATEGORY_HAS_TEAMS";
  return error.code === "42501" ? "FORBIDDEN" : "inconnue";
}

/** Coche / décoche des modèles de catégories de la saison (copie libellé, années, genre). */
export async function syncTemplateCategories(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const supabase = await createServerSupabase();

  const checked = new Set(
    formData
      .getAll("templateId")
      .map(String)
      .filter((v) => z.string().uuid().safeParse(v).success),
  );
  const [{ data: templates }, { data: existing }] = await Promise.all([
    supabase
      .from("category_templates")
      .select("id, label, birth_year_min, birth_year_max, gender_rule, sort_order")
      .eq("season_id", tournament.season_id)
      .order("sort_order"),
    supabase
      .from("tournament_categories")
      .select("id, label, birth_year_min, birth_year_max, gender_rule, sort_order")
      .eq("tournament_id", tournament.id),
  ]);
  const current = existing ?? [];
  let nextOrder = current.reduce((m, c) => Math.max(m, c.sort_order), 0);

  for (const t of templates ?? []) {
    const match = current.filter(
      (c) =>
        c.label === t.label &&
        c.birth_year_min === t.birth_year_min &&
        c.birth_year_max === t.birth_year_max &&
        c.gender_rule === t.gender_rule,
    );
    if (checked.has(t.id) && match.length === 0) {
      nextOrder += 1;
      const { error } = await supabase.from("tournament_categories").insert({
        tournament_id: tournament.id,
        label: t.label,
        birth_year_min: t.birth_year_min,
        birth_year_max: t.birth_year_max,
        gender_rule: t.gender_rule,
        sort_order: nextOrder,
      });
      if (error) done(tournament.id, `erreur=${encodeURIComponent(failureCode(error))}`);
    } else if (!checked.has(t.id) && match.length > 0) {
      const { error } = await supabase
        .from("tournament_categories")
        .delete()
        .in("id", match.map((c) => c.id))
        .eq("tournament_id", tournament.id);
      if (error) done(tournament.id, `erreur=${encodeURIComponent(failureCode(error))}`);
    }
  }
  done(tournament.id, "ok=1");
}

export async function addCustomCategory(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const parsed = customCategoryFormSchema.safeParse({
    label: str(formData, "label"),
    birthYearMin: str(formData, "birthYearMin"),
    birthYearMax: str(formData, "birthYearMax"),
    genderRule: str(formData, "genderRule"),
  });
  if (!parsed.success) done(tournament.id, "erreur=INVALID_FORM");
  const v = parsed.data;

  const supabase = await createServerSupabase();
  const { data: last } = await supabase
    .from("tournament_categories")
    .select("sort_order")
    .eq("tournament_id", tournament.id)
    .order("sort_order", { ascending: false })
    .limit(1);
  const { error } = await supabase.from("tournament_categories").insert({
    tournament_id: tournament.id,
    label: v.label,
    birth_year_min: v.birthYearMin,
    birth_year_max: v.birthYearMax,
    gender_rule: v.genderRule,
    sort_order: (last?.[0]?.sort_order ?? 0) + 1,
  });
  if (error) done(tournament.id, `erreur=${encodeURIComponent(failureCode(error))}`);
  done(tournament.id, "ok=1");
}

export async function deleteCategory(formData: FormData) {
  const id = str(formData, "id");
  const { tournament } = await requireTournamentManager(id);
  const categoryId = z.string().uuid().safeParse(str(formData, "categoryId"));
  if (!categoryId.success) done(tournament.id, "erreur=CATEGORY_NOT_FOUND");

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("tournament_categories")
    .delete()
    .eq("id", categoryId.data)
    .eq("tournament_id", tournament.id);
  if (error) done(tournament.id, `erreur=${encodeURIComponent(failureCode(error))}`);
  done(tournament.id, "ok=1");
}

/** Composition envoyée à set_play_groups (identifiants des groupes ignorés : la base les attribue). */
const playGroupsSchema = z
  .array(z.object({ categoryIds: z.array(z.string().uuid()).min(1).max(200), finalsMerged: z.boolean() }))
  .min(1)
  .max(200);

const groupsFailure = (code: string): PlayGroupsResult => ({ ok: false, code, message: tournamentErrorMessage(code) });

/**
 * Rencontres entre catégories : enregistre la composition des groupes (toutes
 * les catégories, chacune une fois). Avec un planning enregistré, set_play_groups
 * refuse (PLAY_GROUPS_SCHEDULE_EXISTS) sauf `clearSchedule` : le planning est
 * alors supprimé dans la même opération.
 */
export async function savePlayGroups(
  tournamentId: string,
  groups: PlayGroup[],
  clearSchedule: boolean,
): Promise<PlayGroupsResult> {
  // Session expirée : un échec lisible plutôt qu'une redirection.
  if (!(await getSessionUser())) return groupsFailure("SESSION_EXPIRED");
  const { tournament } = await requireTournamentManager(tournamentId);
  const parsed = playGroupsSchema.safeParse(
    Array.isArray(groups) ? groups.map((g) => ({ categoryIds: g?.categoryIds, finalsMerged: g?.finalsMerged })) : null,
  );
  if (!parsed.success) return groupsFailure("PLAY_GROUPS_INVALID");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("set_play_groups", {
    p_tournament_id: tournament.id,
    p_groups: parsed.data,
    p_clear_schedule: clearSchedule === true,
  });
  if (error) return groupsFailure(rpcErrorCode(error) || (error.code === "42501" ? "FORBIDDEN" : "inconnue"));
  revalidatePath(`/espace/tournois/${tournament.id}`, "layout");
  return { ok: true };
}

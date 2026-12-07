"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { customCategoryFormSchema } from "@/lib/tournaments/forms";
import { createServerSupabase } from "@/lib/supabase/server";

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

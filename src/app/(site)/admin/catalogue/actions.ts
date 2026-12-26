"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { activityFormSchema, ruleFromFields } from "@/lib/admin/forms";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function parseActivity(formData: FormData) {
  return activityFormSchema.safeParse({
    programId: str(formData, "programId"),
    familyId: str(formData, "familyId"),
    name: str(formData, "name"),
    description: str(formData, "description"),
    durationMinutes: str(formData, "durationMinutes"),
    rule: ruleFromFields((n) => str(formData, n)),
  });
}

export async function createActivity(formData: FormData) {
  await requireArchitect();
  const parsed = parseActivity(formData);
  if (!parsed.success) redirect("/admin/catalogue?erreur=INVALID_FORM");
  const a = parsed.data;
  const supabase = await createServerSupabase();
  const { error } = await supabase.from("activities").insert({
    program_id: a.programId,
    family_id: a.familyId,
    committee_id: null,
    name: a.name,
    description: a.description || null,
    default_rule: a.rule,
    default_duration_minutes: a.durationMinutes,
  });
  if (error) redirect("/admin/catalogue?erreur=inconnue");
  revalidatePath("/admin/catalogue");
  redirect("/admin/catalogue?ok=1");
}

export async function updateActivity(formData: FormData) {
  await requireArchitect();
  const id = z.string().uuid().safeParse(str(formData, "id"));
  const parsed = parseActivity(formData);
  if (!id.success || !parsed.success) redirect("/admin/catalogue?erreur=INVALID_FORM");
  const a = parsed.data;
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("activities")
    .update({
      family_id: a.familyId,
      name: a.name,
      description: a.description || null,
      default_rule: a.rule,
      default_duration_minutes: a.durationMinutes,
    })
    .eq("id", id.data)
    .is("committee_id", null);
  if (error) redirect("/admin/catalogue?erreur=inconnue");
  revalidatePath("/admin/catalogue");
  redirect("/admin/catalogue?ok=1");
}

export async function setActivityArchived(formData: FormData) {
  await requireArchitect();
  const id = z.string().uuid().safeParse(str(formData, "id"));
  if (!id.success) redirect("/admin/catalogue?erreur=INVALID_FORM");
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("activities")
    .update({ is_archived: str(formData, "archived") === "true" })
    .eq("id", id.data)
    .is("committee_id", null);
  if (error) redirect("/admin/catalogue?erreur=inconnue");
  revalidatePath("/admin/catalogue");
  redirect("/admin/catalogue?ok=1");
}

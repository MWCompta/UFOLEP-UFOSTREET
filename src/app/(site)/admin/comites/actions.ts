"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { committeeFormSchema } from "@/lib/admin/forms";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function parseForm(formData: FormData) {
  return committeeFormSchema.safeParse({
    code: str(formData, "code"),
    name: str(formData, "name"),
    department: str(formData, "department"),
    region: str(formData, "region"),
    isActive: str(formData, "isActive"),
  });
}

export async function createCommittee(formData: FormData) {
  await requireArchitect();
  const parsed = parseForm(formData);
  if (!parsed.success) redirect("/admin/comites?erreur=INVALID_FORM");
  const { code, name, department, region, isActive } = parsed.data;
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("committees")
    .insert({ code, name, department, region: region || null, is_active: isActive });
  if (error) redirect("/admin/comites?erreur=inconnue");
  revalidatePath("/admin/comites");
  redirect("/admin/comites?ok=1");
}

export async function updateCommittee(formData: FormData) {
  await requireArchitect();
  const id = z.string().uuid().safeParse(str(formData, "id"));
  const parsed = parseForm(formData);
  if (!id.success || !parsed.success) redirect("/admin/comites?erreur=INVALID_FORM");
  const { name, department, region, isActive } = parsed.data;
  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("committees")
    .update({ name, department, region: region || null, is_active: isActive })
    .eq("id", id.data);
  if (error) redirect("/admin/comites?erreur=inconnue");
  revalidatePath("/admin/comites");
  redirect("/admin/comites?ok=1");
}

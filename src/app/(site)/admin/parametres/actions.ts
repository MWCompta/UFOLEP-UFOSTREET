"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { settingsFormSchema } from "@/lib/admin/forms";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

export async function saveSettings(formData: FormData) {
  await requireArchitect();
  const parsed = settingsFormSchema.safeParse({
    publicRefreshSeconds: String(formData.get("publicRefreshSeconds") ?? ""),
    committeeManagersEnabled: String(formData.get("committeeManagersEnabled") ?? ""),
  });
  if (!parsed.success) redirect("/admin/parametres?erreur=INVALID_FORM");

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .from("platform_settings")
    .update({
      public_refresh_seconds: parsed.data.publicRefreshSeconds,
      committee_managers_enabled: parsed.data.committeeManagersEnabled,
    })
    .eq("id", true);
  if (error) redirect("/admin/parametres?erreur=inconnue");
  revalidatePath("/admin/parametres");
  redirect("/admin/parametres?ok=1");
}

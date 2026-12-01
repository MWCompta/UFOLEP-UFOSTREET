"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { roleGrantSchema } from "@/lib/admin/forms";
import { requireArchitect } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

const back = (q: string) => `/admin/utilisateurs?${q}`;
const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

export async function grantRole(formData: FormData) {
  await requireArchitect();
  const committee = str(formData, "committeeId");
  const parsed = roleGrantSchema.safeParse({
    userId: str(formData, "userId"),
    role: str(formData, "role"),
    committeeId: committee === "" ? null : committee,
  });
  if (!parsed.success) redirect(back("erreur=INVALID_FORM"));
  const { userId, role } = parsed.data;
  const committeeId = role === "architect" ? null : parsed.data.committeeId;
  if (role === "tournament_manager" && committeeId === null) redirect(back("erreur=INVALID_FORM"));

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("grant_role", {
    p_user_id: userId,
    p_role: role,
    p_committee_id: committeeId,
    p_tournament_id: null,
  });
  if (error) redirect(back(`erreur=${encodeURIComponent(rpcErrorCode(error) || "inconnue")}`));
  revalidatePath("/admin/utilisateurs");
  redirect(back("ok=1"));
}

export async function revokeRole(formData: FormData) {
  await requireArchitect();
  const parsed = z.string().uuid().safeParse(str(formData, "assignmentId"));
  if (!parsed.success) redirect(back("erreur=INVALID_FORM"));

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("revoke_role", { p_assignment_id: parsed.data });
  if (error) redirect(back(`erreur=${encodeURIComponent(rpcErrorCode(error) || "inconnue")}`));
  revalidatePath("/admin/utilisateurs");
  redirect(back("ok=1"));
}

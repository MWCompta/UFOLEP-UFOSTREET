"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { appBaseUrl } from "@/lib/app-url";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { requireArchitect } from "@/lib/auth/session";
import { getMailer } from "@/lib/mail/mailer";
import { accessRequestDecisionEmail } from "@/lib/mail/templates";
import { createServerSupabase } from "@/lib/supabase/server";

const decisionSchema = z.object({
  requestId: z.string().uuid(),
  approve: z.boolean(),
  note: z.string().trim().max(2000),
});

type RequesterRow = { profiles: { email: string | null } | null; committees: { name: string } | null };

async function notifyRequester(requestId: string, approved: boolean, note: string | null) {
  const origin = appBaseUrl(process.env);
  if (!origin) throw new Error("APP_URL est manquant");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .from("access_requests")
    .select("profiles!access_requests_user_id_fkey(email), committees(name)")
    .eq("id", requestId)
    .maybeSingle();
  if (error) throw error;
  const row = data as unknown as RequesterRow | null;
  const email = row?.profiles?.email;
  if (!email) throw new Error("Adresse e-mail du demandeur introuvable");
  const mail = accessRequestDecisionEmail({
    approved,
    committeeName: row?.committees?.name ?? "—",
    note,
    appUrl: `${origin}/espace`,
  });
  await getMailer().send({ to: [email], ...mail });
}

async function decide(formData: FormData, approve: boolean) {
  await requireArchitect();
  const parsed = decisionSchema.safeParse({
    requestId: formData.get("requestId"),
    approve,
    note: String(formData.get("note") ?? ""),
  });
  if (!parsed.success) redirect("/admin/demandes?erreur=INVALID_FORM");
  const { requestId, note } = parsed.data;

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("decide_access_request", {
    p_request_id: requestId,
    p_approve: approve,
    p_note: note === "" ? null : note,
  });
  if (error) {
    redirect(`/admin/demandes?erreur=${encodeURIComponent(rpcErrorCode(error) || "inconnue")}`);
  }

  try {
    await notifyRequester(requestId, approve, note === "" ? null : note);
  } catch (e) {
    console.error("Échec de l'envoi de l'e-mail de décision", e);
  }
  revalidatePath("/admin", "layout");
  redirect("/admin/demandes?ok=1");
}

export async function approveRequest(formData: FormData) {
  await decide(formData, true);
}

export async function rejectRequest(formData: FormData) {
  await decide(formData, false);
}

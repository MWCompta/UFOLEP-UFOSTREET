"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { appBaseUrl } from "@/lib/app-url";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import { accessRequestSchema, signUpSchema } from "@/lib/access-requests/schemas";
import { sendSignupConfirmation } from "@/lib/auth/email-links";
import { getSessionUser } from "@/lib/auth/session";
import { getMailer } from "@/lib/mail/mailer";
import { newAccessRequestEmail } from "@/lib/mail/templates";
import { clientIpHash } from "@/lib/registration/client-ip";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

function text(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v : "";
}

export async function signUpForAccess(formData: FormData) {
  const parsed = signUpSchema.safeParse({
    firstName: text(formData, "firstName"),
    lastName: text(formData, "lastName"),
    email: text(formData, "email"),
    password: text(formData, "password"),
  });
  if (!parsed.success) redirect("/demande-acces?erreur=inscription_champs");

  // Après la réponse : même réponse et même délai que l'adresse soit déjà inscrite ou non.
  after(async () => {
    try {
      const ipHash = await clientIpHash(await headers(), process.env.RATE_LIMIT_SALT);
      await sendSignupConfirmation({ ...parsed.data, ipHash });
    } catch (e) {
      console.error("Échec de l'envoi (création de compte)", e instanceof Error ? e.message : e);
    }
  });
  redirect("/demande-acces?inscription=envoyee");
}

async function notifyArchitects(args: {
  committeeId: string;
  functionTitle: string;
  message: string | null;
  requesterName: string;
  requesterEmail: string;
}) {
  const origin = appBaseUrl(process.env);
  if (!origin) throw new Error("APP_URL est manquant");
  const admin = createAdminSupabase();
  const [{ data: committee, error: committeeError }, { data: architects, error: architectsError }] = await Promise.all([
    admin.from("committees").select("name").eq("id", args.committeeId).maybeSingle(),
    admin.from("role_assignments").select("profiles!role_assignments_user_id_fkey(email)").eq("role", "architect"),
  ]);
  if (committeeError) throw committeeError;
  if (architectsError) throw architectsError;
  const to = (architects ?? [])
    .map((r) => (r.profiles as unknown as { email: string | null } | null)?.email)
    .filter((e): e is string => !!e);
  if (to.length === 0) {
    console.warn("Aucun architecte destinataire pour la notification de demande d'accès");
    return;
  }
  const mail = newAccessRequestEmail({
    requesterName: args.requesterName,
    requesterEmail: args.requesterEmail,
    committeeName: committee?.name ?? "—",
    functionTitle: args.functionTitle,
    message: args.message,
    reviewUrl: `${origin}/admin/demandes`,
  });
  await getMailer().send({ to, ...mail });
}

export async function submitAccessRequest(formData: FormData) {
  const user = await getSessionUser();
  if (!user) redirect("/demande-acces");

  const parsed = accessRequestSchema.safeParse({
    committeeId: text(formData, "committeeId"),
    functionTitle: text(formData, "functionTitle"),
    message: text(formData, "message"),
  });
  if (!parsed.success) redirect("/demande-acces?erreur=champs");
  const { committeeId, functionTitle, message } = parsed.data;

  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("submit_access_request", {
    p_committee_id: committeeId,
    p_function_title: functionTitle,
    p_message: message === "" ? null : message,
  });
  if (error) {
    const code = rpcErrorCode(error);
    redirect(`/demande-acces?erreur=${encodeURIComponent(code || "inconnue")}`);
  }

  try {
    await notifyArchitects({
      committeeId,
      functionTitle,
      message: message === "" ? null : message,
      requesterName: [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email,
      requesterEmail: user.email,
    });
  } catch (e) {
    console.error("Échec de l'envoi de la notification de demande d'accès", e);
  }
  redirect("/demande-acces?demande=envoyee");
}

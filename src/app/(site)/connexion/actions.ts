"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { sendLoginLink } from "@/lib/auth/email-links";
import { homePathFor } from "@/lib/auth/session-model";
import { getSessionUser } from "@/lib/auth/session";
import { clientIpHash } from "@/lib/registration/client-ip";
import { createServerSupabase } from "@/lib/supabase/server";

function field(formData: FormData, name: string, trim = true): string {
  const v = formData.get(name);
  if (typeof v !== "string") return "";
  return trim ? v.trim() : v;
}

export async function signInWithPassword(formData: FormData) {
  const email = field(formData, "email");
  const password = field(formData, "password", false);
  if (!email || !password) redirect("/connexion?erreur=champs");

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) redirect("/connexion?erreur=identifiants");

  const user = await getSessionUser();
  redirect(user ? homePathFor(user) : "/espace");
}

export async function sendMagicLink(formData: FormData) {
  const email = field(formData, "email");
  if (!email) redirect("/connexion?erreur=champs");

  // Après la réponse : même réponse et même délai que le compte existe ou non.
  after(async () => {
    try {
      const ipHash = await clientIpHash(await headers(), process.env.RATE_LIMIT_SALT);
      await sendLoginLink(email, ipHash);
    } catch (e) {
      console.error("Échec de l'envoi (lien de connexion)", e instanceof Error ? e.message : e);
    }
  });
  redirect("/connexion?lien=envoye");
}

export async function signOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/");
}

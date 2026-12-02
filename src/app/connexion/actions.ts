"use server";

import { appBaseUrl } from "@/lib/app-url";
import { redirect } from "next/navigation";
import { homePathFor } from "@/lib/auth/session-model";
import { getSessionUser } from "@/lib/auth/session";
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

  const origin = appBaseUrl(process.env);
  if (!origin) redirect("/connexion?erreur=envoi");

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });
  if (error) redirect("/connexion?erreur=envoi");
  redirect("/connexion?lien=envoye");
}

export async function signOut() {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/");
}

"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { homePathFor } from "@/lib/auth/session-model";
import { getSessionUser } from "@/lib/auth/session";
import { createServerSupabase } from "@/lib/supabase/server";

function field(formData: FormData, name: string): string {
  const v = formData.get(name);
  return typeof v === "string" ? v.trim() : "";
}

export async function signInWithPassword(formData: FormData) {
  const email = field(formData, "email");
  const password = field(formData, "password");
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

  const h = await headers();
  const origin =
    process.env.APP_URL ??
    h.get("origin") ??
    `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;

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

import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { isArchitect, toSessionUser, type SessionUser } from "./session-model";

export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  const authUser = data.user;
  if (!authUser || authUser.is_anonymous) return null;

  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, email, first_name, last_name")
      .eq("id", authUser.id)
      .maybeSingle(),
    supabase
      .from("role_assignments")
      .select("role, committee_id, tournament_id")
      .eq("user_id", authUser.id),
  ]);
  if (!profile) return null;
  return toSessionUser(profile, roles ?? []);
}

export async function requireArchitect(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/connexion");
  if (!isArchitect(user)) notFound();
  return user;
}

/**
 * Une personne (compte non anonyme) est-elle connectée ? Sert uniquement à l'affichage
 * (navigation, boutons) : jamais à une décision d'autorisation.
 */
export const isSignedIn = cache(async (): Promise<boolean> => {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return false;
  try {
    const supabase = await createServerSupabase();
    const { data } = await supabase.auth.getClaims();
    return Boolean(data?.claims && !data.claims.is_anonymous);
  } catch {
    return false;
  }
});

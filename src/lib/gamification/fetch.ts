/**
 * Lecture de `public_gamification`, avec le client Supabase du serveur ou du navigateur. En erreur ou
 * illisible : null (les pages s'affichent sans badges ni « Tous présents »).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicGamificationSchema, type PublicGamification } from "./schemas";

export async function readGamification(supabase: SupabaseClient, slug: string): Promise<PublicGamification | null> {
  let res: { data: unknown; error: { message: string } | null };
  try {
    res = await supabase.rpc("public_gamification", { p_slug: slug });
  } catch (e) {
    res = { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
  }
  const { data, error } = res;
  if (error) {
    console.error("public_gamification", error.message);
    return null;
  }
  // Tournoi brouillon ou introuvable : réponse valide, rien à lire.
  if (data == null) return null;
  const r = publicGamificationSchema.safeParse(data);
  if (!r.success) {
    console.error("public_gamification : forme invalide", r.error.message);
    return null;
  }
  return r.data;
}

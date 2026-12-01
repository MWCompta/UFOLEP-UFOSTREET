import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Clé de service : contourne la RLS. Réservé aux actions serveur explicitement listées. */
export function createAdminSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL est manquant");
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY est manquant");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

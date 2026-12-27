import type { SupabaseClient } from "@supabase/supabase-js";

/** Rafraîchissement par défaut des pages publiques (valeur initiale de `platform_settings`). */
export const DEFAULT_PUBLIC_REFRESH_MS = 10_000;

/**
 * Intervalle de relecture des pages publiques, réglé par l'architecte dans
 * /admin/parametres (`platform_settings.public_refresh_seconds`, 3 à 120 s).
 * Valeur par défaut si la lecture échoue ou sort des bornes.
 */
export function refreshMsFromSeconds(seconds: unknown): number {
  if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 3 || seconds > 120)
    return DEFAULT_PUBLIC_REFRESH_MS;
  return seconds * 1000;
}

export async function loadPublicRefreshMs(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.from("platform_settings").select("public_refresh_seconds").maybeSingle();
  if (error) return DEFAULT_PUBLIC_REFRESH_MS;
  return refreshMsFromSeconds(data?.public_refresh_seconds);
}

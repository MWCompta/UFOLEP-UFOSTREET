import "server-only";
import { createClient } from "@supabase/supabase-js";
import { PROVISIONAL_UFOSTREET_THEME, resolveTheme, type ThemeTokens } from "@/domain/theme/tokens";

/** Dispositif dont le thème habille le site. */
export const SITE_PROGRAM_SLUG = "ufostreet";

/** URL publique d'un logo du bucket `program-assets`, ou null. */
export function programLogoUrl(logoPath: string | null): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return logoPath && base ? `${base}/storage/v1/object/public/program-assets/${logoPath}` : null;
}

/** Thème du dispositif actif, lu en base (lecture publique) ; thème provisoire si indisponible. */
export async function loadSiteTheme(): Promise<ThemeTokens> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return PROVISIONAL_UFOSTREET_THEME;
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase
      .from("programs")
      .select("theme")
      .eq("slug", SITE_PROGRAM_SLUG)
      .eq("is_active", true)
      .maybeSingle();
    if (error || !data) return PROVISIONAL_UFOSTREET_THEME;
    return resolveTheme(data.theme);
  } catch {
    return PROVISIONAL_UFOSTREET_THEME;
  }
}

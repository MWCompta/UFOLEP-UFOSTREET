import type { SupabaseClient } from "@supabase/supabase-js";
import { BRAND_ALT } from "@/lib/brand/assets";
import { visualPublicUrl } from "@/lib/visuals/paths";

/** Logo de la structure organisatrice, au centre du bandeau. */
export type StructureLogo = { url: string; alt: string };

/**
 * Logo de structure à afficher, ou null sans logo enregistré (le nom seul n'apparaît pas).
 * Texte alternatif : le nom saisi par le chargé, sinon « Structure organisatrice ».
 */
export function structureLogo(
  base: string | undefined,
  path: string | null,
  name: string | null,
): StructureLogo | null {
  const url = visualPublicUrl(base, path);
  if (!url) return null;
  return { url, alt: name?.trim() || BRAND_ALT.structure };
}

async function loadBy(
  supabase: SupabaseClient,
  column: "id" | "slug",
  value: string,
): Promise<{ structure: StructureLogo | null }> {
  try {
    const { data, error } = await supabase
      .from("tournaments")
      .select("structure_logo_path, structure_name")
      .eq(column, value)
      .maybeSingle();
    if (error || !data) return { structure: null };
    const row = data as { structure_logo_path: string | null; structure_name: string | null };
    return {
      structure: structureLogo(process.env.NEXT_PUBLIC_SUPABASE_URL, row.structure_logo_path, row.structure_name),
    };
  } catch {
    return { structure: null };
  }
}

/** Logo de structure d'un tournoi (par identifiant) ; null si absent ou illisible. */
export function loadTournamentBrand(
  supabase: SupabaseClient,
  tournamentId: string,
): Promise<{ structure: StructureLogo | null }> {
  return loadBy(supabase, "id", tournamentId);
}

/** Logo de structure d'un tournoi (par adresse publique) ; null si absent, en brouillon ou illisible. */
export function loadTournamentBrandBySlug(
  supabase: SupabaseClient,
  slug: string,
): Promise<{ structure: StructureLogo | null }> {
  return loadBy(supabase, "slug", slug);
}

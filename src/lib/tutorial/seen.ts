import "server-only";
import { createServerSupabase } from "@/lib/supabase/server";
import type { TourId } from "./types";

/**
 * Parcours déjà vus par la personne connectée (la RLS ne rend que ses lignes).
 * `null` si la lecture échoue : l'appelant ne lance alors aucun parcours.
 */
export async function seenTours(): Promise<Set<TourId> | null> {
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.from("tutorial_views").select("tour");
    if (error || !data) return null;
    return new Set(data.map((row) => row.tour as TourId));
  } catch {
    return null;
  }
}

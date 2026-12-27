"use server";

import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { hasManagerRole, isArchitect } from "@/lib/auth/session-model";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOUR_IDS } from "./types";

const tourSchema = z.enum(TOUR_IDS);

/**
 * Enregistre un parcours comme vu pour le compte connecté. Ne lève jamais d'exception :
 * un échec d'enregistrement ne doit pas empêcher de fermer le didacticiel.
 */
export async function markTourSeen(tour: string): Promise<{ ok: boolean }> {
  const parsed = tourSchema.safeParse(tour);
  if (!parsed.success) return { ok: false };
  try {
    const user = await getSessionUser();
    if (!user || !hasManagerRole(user)) return { ok: false };
    if (parsed.data === "administration" && !isArchitect(user)) return { ok: false };
    const supabase = await createServerSupabase();
    const { error } = await supabase
      .from("tutorial_views")
      .upsert({ user_id: user.id, tour: parsed.data }, { onConflict: "user_id,tour", ignoreDuplicates: true });
    return { ok: !error };
  } catch {
    return { ok: false };
  }
}

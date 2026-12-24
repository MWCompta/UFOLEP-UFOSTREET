"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";

export type PairActionResult = { ok: true } | ActionFailure;

const pairSchema = z.object({ a: z.string().uuid(), b: z.string().uuid() }).refine((p) => p.a !== p.b);

/**
 * « C'est la même personne » / « Personnes différentes » (spec module 6c § 6.4) : décision sur deux
 * fiches ; la base vérifie que l'utilisateur voit les deux (FORBIDDEN sinon).
 */
export async function decidePersonPair(a: string, b: string, same: boolean): Promise<PairActionResult> {
  if (!(await getSessionUser())) redirect("/connexion");
  const parsed = pairSchema.safeParse({ a, b });
  if (!parsed.success || typeof same !== "boolean") return failure("INVALID_FORM");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("decide_person_pair", {
    p_player_a: parsed.data.a,
    p_player_b: parsed.data.b,
    p_same: same,
  });
  if (error) return rpcFailure(error);
  revalidatePath("/espace/saison");
  return { ok: true };
}

/** Annulation depuis « Décisions prises » : la paire redevient candidate. */
export async function undoPersonPair(a: string, b: string): Promise<PairActionResult> {
  if (!(await getSessionUser())) redirect("/connexion");
  const parsed = pairSchema.safeParse({ a, b });
  if (!parsed.success) return failure("INVALID_FORM");
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc("undo_person_pair", { p_player_a: parsed.data.a, p_player_b: parsed.data.b });
  if (error) return rpcFailure(error);
  revalidatePath("/espace/saison");
  return { ok: true };
}

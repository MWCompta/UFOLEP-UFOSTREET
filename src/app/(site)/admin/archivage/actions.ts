"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireArchitect } from "@/lib/auth/session";
import { failure, rpcFailure, type ActionFailure } from "@/lib/results/save";
import { createServerSupabase } from "@/lib/supabase/server";

const idsSchema = z.array(z.string().uuid()).max(1000);

/**
 * « Archiver tous ces tournois » (module 6c) : architecte ; les tournois affichés par le filtre. La base
 * n'archive que ceux encore terminés et renvoie leur nombre.
 */
export async function archiveTournaments(ids: string[]): Promise<{ ok: true; count: number } | ActionFailure> {
  await requireArchitect();
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return failure("INVALID_FORM");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("archive_tournaments", { p_ids: parsed.data });
  if (error) return rpcFailure(error);
  revalidatePath("/admin/archivage");
  revalidatePath("/espace/tournois", "layout");
  return { ok: true, count: typeof data === "number" ? data : 0 };
}

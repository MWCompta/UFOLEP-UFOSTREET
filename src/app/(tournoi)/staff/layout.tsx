import type { ReactNode } from "react";
import { z } from "zod";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { isSignedIn } from "@/lib/auth/session";
import { loadTournamentBrand, type StructureLogo } from "@/lib/brand/tournament-brand";
import { createServerSupabase } from "@/lib/supabase/server";

const contextSchema = z.array(z.object({ tournament_id: z.string().uuid() }));

/**
 * Tournoi de la session staff (anonyme), lu par `staff_context` ; null sans session staff
 * ou si la session ouvre plusieurs tournois (aucun logo ne les représente tous).
 */
async function staffStructure(): Promise<StructureLogo | null> {
  try {
    const supabase = await createServerSupabase();
    const { data: claims } = await supabase.auth.getClaims();
    if (!claims?.claims?.is_anonymous) return null;
    const { data, error } = await supabase.rpc("staff_context");
    const parsed = error ? null : contextSchema.safeParse(data);
    if (!parsed?.success) return null;
    const ids = new Set(parsed.data.map((a) => a.tournament_id));
    if (ids.size !== 1) return null;
    return (await loadTournamentBrand(supabase, [...ids][0])).structure;
  } catch {
    return null;
  }
}

/** Pages du staff : traitées comme les pages d'un tournoi (logo de structure de la session). */
export default async function StaffLayout({ children }: { children: ReactNode }) {
  const [structure, signedIn] = await Promise.all([staffStructure(), isSignedIn()]);
  return (
    <SiteChrome structure={structure} signedIn={signedIn}>
      {children}
    </SiteChrome>
  );
}

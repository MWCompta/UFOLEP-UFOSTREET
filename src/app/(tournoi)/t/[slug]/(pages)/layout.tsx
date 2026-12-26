import type { ReactNode } from "react";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { isSignedIn } from "@/lib/auth/session";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { createServerSupabase } from "@/lib/supabase/server";

/** Pages publiques d'un tournoi : habillage commun avec le logo de la structure organisatrice. */
export default async function PublicTournamentLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  const { slug } = await params;
  const supabase = await createServerSupabase();
  const [{ structure }, signedIn] = await Promise.all([loadTournamentBrandBySlug(supabase, slug), isSignedIn()]);
  return (
    <SiteChrome structure={structure} signedIn={signedIn}>
      {children}
    </SiteChrome>
  );
}

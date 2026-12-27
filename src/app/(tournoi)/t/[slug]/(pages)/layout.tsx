import type { ReactNode } from "react";
import { RefreshIntervalProvider } from "@/components/live/RefreshInterval";
import { SiteChrome } from "@/components/theme/SiteChrome";
import { isSignedIn } from "@/lib/auth/session";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { loadPublicRefreshMs } from "@/lib/settings/public-refresh";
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
  const [{ structure }, signedIn, refreshMs] = await Promise.all([
    loadTournamentBrandBySlug(supabase, slug),
    isSignedIn(),
    loadPublicRefreshMs(supabase),
  ]);
  return (
    <SiteChrome structure={structure} signedIn={signedIn}>
      <RefreshIntervalProvider ms={refreshMs}>{children}</RefreshIntervalProvider>
    </SiteChrome>
  );
}

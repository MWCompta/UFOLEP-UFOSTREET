import type { ReactNode } from "react";
import { LogoBand } from "@/components/theme/LogoBand";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { createServerSupabase } from "@/lib/supabase/server";

/** Écran géant : bandeau compact seulement (ni en-tête ni bas de page). */
export default async function PresenterScreenLayout({
  params,
  children,
}: {
  params: Promise<{ slug: string }>;
  children: ReactNode;
}) {
  const { slug } = await params;
  const { structure } = await loadTournamentBrandBySlug(await createServerSupabase(), slug);
  return (
    <>
      <LogoBand structure={structure} compact />
      <div className="flex flex-1 flex-col">{children}</div>
    </>
  );
}

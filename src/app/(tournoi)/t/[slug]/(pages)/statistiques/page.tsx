import type { Metadata } from "next";
import { TournamentBar } from "@/components/public/TournamentBar";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { PublicStats } from "@/components/stats/PublicStats";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { createServerSupabase } from "@/lib/supabase/server";

type Props = { params: Promise<{ slug: string }> };

/**
 * Lecture légère (mémorisée par requête) : nom, statut et catégories du tournoi ; `notFound()` si le
 * tournoi est absent ou en brouillon. Les statistiques sont lues et calculées dans le navigateur.
 */
const loadTournament = cache(async function loadTournament(slug: string) {
  const supabase = await createServerSupabase();
  const { data: t } = await supabase
    .from("tournaments")
    .select("id, name, slug, status")
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!t) notFound();
  const { data: categories, error } = await supabase
    .from("tournament_categories")
    .select("id, label")
    .eq("tournament_id", t.id)
    .order("sort_order");
  if (error) console.error("tournament_categories", error.message);
  return {
    name: t.name as string,
    slug: t.slug as string,
    closed: t.status === "finished" || t.status === "archived",
    categories: error ? null : ((categories ?? []) as { id: string; label: string }[]),
  };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const t = await loadTournament(slug);
  return { title: `Statistiques — ${t.name}` };
}

export default async function PublicStatisticsPage({ params }: Props) {
  const { slug } = await params;
  const t = await loadTournament(slug);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={t.slug} />
      <TournamentBar slug={t.slug} name={t.name} current="statistiques" />
      <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 px-4 py-8">
        <SectionTitle as="h1">
          <span className="brush">Statistiques</span>
        </SectionTitle>
        {t.categories ? (
          <PublicStats slug={t.slug} closed={t.closed} categories={t.categories} />
        ) : (
          <p role="alert" className="border-2 border-primary p-3">
            Les statistiques ne peuvent pas être chargées pour le moment. Réessayez plus tard.
          </p>
        )}
      </div>
    </main>
  );
}

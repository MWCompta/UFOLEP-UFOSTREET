import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PublicResults } from "@/components/closure/PublicResults";
import { TournamentChallenges } from "@/components/gamification/TournamentChallenges";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { TournamentHero } from "@/components/public/TournamentHero";
import { TournamentNav } from "@/components/public/TournamentNav";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { isClosed } from "@/domain/tournament/status";
import { appBaseUrl } from "@/lib/app-url";
import { BRAND } from "@/lib/brand/assets";
import { liveHeaderData } from "@/lib/live/header-data";
import { isRegistrationOpen } from "@/lib/registration/open";
import { loadPublicNav } from "@/lib/schedule/public-load";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow, type TournamentRow } from "@/lib/tournaments/access";
import { visualPublicUrl } from "@/lib/visuals/paths";

type Props = { params: Promise<{ slug: string }> };

/** Tournoi publié (brouillon exclu), mémorisé par requête : `generateMetadata` et la page le partagent. */
const loadTournament = cache(async function loadTournament(slug: string): Promise<TournamentRow> {
  const supabase = await createServerSupabase();
  const { data: row } = await supabase
    .from("tournaments")
    .select(TOURNAMENT_COLUMNS)
    .eq("slug", slug)
    .neq("status", "draft")
    .maybeSingle();
  if (!row) notFound();
  return toTournamentRow(row as Record<string, unknown>);
});

const posterUrls = (t: TournamentRow) => ({
  posterUrl: visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, t.posterImagePath),
  posterPdfUrl: visualPublicUrl(process.env.NEXT_PUBLIC_SUPABASE_URL, t.posterPdfPath),
});

/** Aperçu de partage : l'affiche, sinon le logo UFOSTREET (adresse absolue, depuis APP_URL). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const t = await loadTournament(slug);
  const { posterUrl } = posterUrls(t);
  const base = appBaseUrl(process.env);
  const image = posterUrl ?? (base ? `${base}${BRAND.ufostreet.black}` : null);
  return image ? { openGraph: { images: [image] } } : {};
}

export default async function PublicTournamentPage({ params }: Props) {
  const { slug } = await params;
  const t = await loadTournament(slug);
  const supabase = await createServerSupabase();
  const [{ data: categories, error: categoriesError }, { count }, { schedule, planImageUrl }] = await Promise.all([
    supabase.from("tournament_categories").select("id, label").eq("tournament_id", t.id).order("sort_order"),
    supabase.from("public_teams").select("id", { count: "exact", head: true }).eq("tournament_id", t.id),
    loadPublicNav(t.slug),
  ]);
  if (categoriesError) console.error("tournament_categories", categoriesError.message);
  const closed = isClosed(t.status);
  const published = schedule !== null;

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={t.slug} />
      <TournamentHero
        tournament={t}
        {...posterUrls(t)}
        teamCount={count ?? 0}
        registrationOpen={!closed && isRegistrationOpen(t, new Date())}
      />
      {/* Tournoi terminé : Planning et Statistiques restent proposés (liens de la page de résultats). */}
      <TournamentNav slug={t.slug} current="tournoi" published={published || closed} hasPlan={published && planImageUrl !== null} />

      {closed ? (
        // Tournoi terminé ou archivé (spec module 6a § 5.1) : l'accueil devient la page de résultats,
        // lus et calculés dans le navigateur.
        // Pas de cadre autour : les tableaux de classement portent déjà le leur.
        <div className="mx-auto flex w-full max-w-6xl min-w-0 flex-col px-4 py-8 md:py-11">
          <div className="flex min-w-0 flex-col gap-6">
            {categoriesError ? (
              <p role="alert" className="border-2 border-primary p-3">
                Les résultats ne peuvent pas être chargés pour le moment. Réessayez plus tard.
              </p>
            ) : (
              // Déroulé : ateliers fermés, pour l'avancement des défis du tournoi.
              <LiveProvider slug={t.slug}>
                <PublicResults slug={t.slug} finalsFormat={t.finals.format} categories={categories ?? []} />
              </LiveProvider>
            )}
          </div>
        </div>
      ) : (
        <div className="mx-auto grid w-full max-w-6xl min-w-0 gap-7 px-4 py-8 md:grid-cols-3 md:py-11">
          <section aria-labelledby="categories" className="flex min-w-0 flex-col gap-4 md:col-span-2">
            <SectionTitle id="categories" brush="catégories">
              Les
            </SectionTitle>
            {categories && categories.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <li key={c.id} className="border-2 border-primary bg-background px-3 pt-1.5 pb-1 font-heading text-lg leading-none">
                    {c.label}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted">Les catégories seront précisées prochainement.</p>
            )}
          </section>

          {published && (
            // Une seule lecture du déroulé : bandeau en direct et défis du tournoi.
            <LiveProvider slug={t.slug}>
              <aside className="flex min-w-0 flex-col gap-5" aria-label="Suivre le tournoi">
                {t.status === "in_progress" && (
                  <section aria-labelledby="en-direct" className="panel flex min-w-0 flex-col gap-3 p-5">
                    <h2
                      id="en-direct"
                      className="inline-flex items-center gap-2 self-start bg-accent px-2.5 pt-1 pb-0.5 font-heading text-lg leading-none font-normal text-white"
                    >
                      <span aria-hidden="true" className="size-2 rounded-full bg-white" />
                      En direct
                    </h2>
                    <LiveHeader data={liveHeaderData(schedule.snapshot)} />
                    <Link href={`/t/${t.slug}/classement`} className="flex min-h-11 items-center self-start font-semibold underline underline-offset-4">
                      Classement en direct
                    </Link>
                  </section>
                )}
                <TournamentChallenges slug={t.slug} />
                <Link
                  href={`/t/${t.slug}/ecran`}
                  className="flex min-h-11 items-center self-start text-sm text-muted underline underline-offset-4"
                >
                  Écran géant
                </Link>
              </aside>
            </LiveProvider>
          )}
        </div>
      )}
    </main>
  );
}

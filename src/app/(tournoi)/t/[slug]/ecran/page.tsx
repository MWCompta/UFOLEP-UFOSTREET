import type { Metadata } from "next";
import Link from "next/link";
import { NOTICE } from "@/components/ui/Notice";
import { RefreshIntervalProvider } from "@/components/live/RefreshInterval";
import { PresenterScreen } from "@/components/screen/PresenterScreen";
import { PageHero } from "@/components/ui/PageHero";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { LogoBand } from "@/components/theme/LogoBand";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { screenData } from "@/lib/live/screen-views";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { loadPublicRefreshMs } from "@/lib/settings/public-refresh";
import { createServerSupabase } from "@/lib/supabase/server";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { tournament } = await loadPublicSchedule(slug);
  return { title: `Écran géant — ${tournament.name}` };
}

/**
 * Écran géant public (spec § 5.4) : la page ne rend que l'instantané publié projeté
 * sur ce que lit l'écran ; déroulé, résultats, classement et chrono dans le navigateur.
 * Bandeau compact des logos (UFOLEP + structure) en haut, ni en-tête ni bas de page.
 */
export default async function PresenterScreenPage({ params }: Props) {
  const { slug } = await params;
  const supabase = await createServerSupabase();
  const [{ tournament, schedule }, { structure }, refreshMs] = await Promise.all([
    loadPublicSchedule(slug),
    loadTournamentBrandBySlug(supabase, slug),
    loadPublicRefreshMs(supabase),
  ]);
  if (!schedule)
    return (
      <>
        <LogoBand structure={structure} compact />
        <main className="flex flex-1 flex-col">
          <PageViewPing slug={tournament.slug} />
          <PageHero eyebrow={tournament.name} title="Écran géant" />
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pt-8 pb-14">
            <p role="status" className={NOTICE.info}>
              Écran disponible après la publication du planning.
            </p>
            <Link
              href={`/t/${tournament.slug}`}
              className="self-start font-semibold underline"
            >
              ← {tournament.name}
            </Link>
          </div>
        </main>
      </>
    );
  return (
    <>
      <PageViewPing slug={tournament.slug} />
      <RefreshIntervalProvider ms={refreshMs}>
        <PresenterScreen
          slug={tournament.slug}
          data={screenData(tournament.name, schedule.snapshot)}
          structure={structure}
        />
      </RefreshIntervalProvider>
    </>
  );
}

import type { Metadata } from "next";
import { TournamentBar } from "@/components/public/TournamentBar";
import { BracketView } from "@/components/finals/BracketView";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { liveHeaderData } from "@/lib/live/header-data";
import { standingsSnapshot } from "@/lib/results/public-standings";
import { loadPublicSchedule } from "@/lib/schedule/public-load";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { tournament } = await loadPublicSchedule(slug);
  return { title: `Phase finale — ${tournament.name}` };
}

/**
 * Phase finale publique : la page ne rend que l'instantané publié (équipes, catégories) ; le tableau est lu
 * (`public_finals`) et calculé dans le navigateur, toutes les 10 s. 404 comme `/classement`.
 */
export default async function PublicFinalsPage({ params }: Props) {
  const { slug } = await params;
  const { tournament, schedule } = await loadPublicSchedule(slug);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={tournament.slug} />
      <TournamentBar slug={tournament.slug} name={tournament.name} current="finale" />
      <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4 px-4 py-8">
        <SectionTitle as="h1">
          Phase <span className="brush">finale</span>
        </SectionTitle>
        {schedule ? (
          <LiveProvider slug={tournament.slug}>
            <LiveHeader data={liveHeaderData(schedule.snapshot)} />
            <BracketView slug={tournament.slug} snapshot={standingsSnapshot(schedule.snapshot)} />
          </LiveProvider>
        ) : (
          <p role="status" className="panel p-3">
            La phase finale n&apos;a pas encore commencé.
          </p>
        )}
      </div>
    </main>
  );
}

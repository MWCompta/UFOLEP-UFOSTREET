import type { Metadata } from "next";
import { TournamentBar } from "@/components/public/TournamentBar";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { LiveStandings } from "@/components/results/LiveStandings";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { liveHeaderData } from "@/lib/live/header-data";
import { standingsSnapshot } from "@/lib/results/public-standings";
import { loadPublicSchedule } from "@/lib/schedule/public-load";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { tournament } = await loadPublicSchedule(slug);
  return { title: `Classement — ${tournament.name}` };
}

/**
 * Classement public : la page ne rend que l'instantané publié (projeté sur ce que
 * lit le classement) ; résultats et calcul dans le navigateur, toutes les 10 s.
 */
export default async function PublicStandingsPage({ params }: Props) {
  const { slug } = await params;
  const { tournament, schedule } = await loadPublicSchedule(slug);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={tournament.slug} />
      <TournamentBar slug={tournament.slug} name={tournament.name} current="classement" />
      <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-4 px-4 py-8">
        <SectionTitle as="h1">
          <span className="brush">Classement</span>
        </SectionTitle>
        {schedule ? (
          <LiveProvider slug={tournament.slug}>
            <LiveHeader data={liveHeaderData(schedule.snapshot)} />
            <LiveStandings slug={tournament.slug} snapshot={standingsSnapshot(schedule.snapshot)} />
          </LiveProvider>
        ) : (
          <p role="status" className="panel p-3">
            Classement disponible après la publication du planning.
          </p>
        )}
      </div>
    </main>
  );
}

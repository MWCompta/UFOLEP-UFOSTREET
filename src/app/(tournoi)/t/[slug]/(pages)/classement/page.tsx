import type { Metadata } from "next";
import Link from "next/link";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { LiveStandings } from "@/components/results/LiveStandings";
import { PageViewPing } from "@/components/stats/PageViewPing";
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
    <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-4 px-4 py-6">
      <PageViewPing slug={tournament.slug} />
      <Link href={`/t/${tournament.slug}`} className="text-primary underline">
        ← {tournament.name}
      </Link>
      <h1 className="text-4xl break-words">Classement</h1>
      {schedule ? (
        <>
          <LiveProvider slug={tournament.slug}>
            <LiveHeader data={liveHeaderData(schedule.snapshot)} />
            <LiveStandings slug={tournament.slug} snapshot={standingsSnapshot(schedule.snapshot)} />
          </LiveProvider>
          <Link href={`/t/${tournament.slug}/statistiques`} className="self-end text-sm text-muted underline">
            Statistiques
          </Link>
        </>
      ) : (
        <p role="status" className="rounded border border-muted bg-surface p-3">
          Classement disponible après la publication du planning.
        </p>
      )}
    </main>
  );
}

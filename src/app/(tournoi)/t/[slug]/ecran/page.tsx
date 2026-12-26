import type { Metadata } from "next";
import Link from "next/link";
import { PresenterScreen } from "@/components/screen/PresenterScreen";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { screenData } from "@/lib/live/screen-views";
import { loadPublicSchedule } from "@/lib/schedule/public-load";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { tournament } = await loadPublicSchedule(slug);
  return { title: `Écran géant — ${tournament.name}` };
}

/**
 * Écran géant public (spec § 5.4) : la page ne rend que l'instantané publié projeté
 * sur ce que lit l'écran ; déroulé, résultats, classement et chrono dans le navigateur.
 */
export default async function PresenterScreenPage({ params }: Props) {
  const { slug } = await params;
  const { tournament, schedule } = await loadPublicSchedule(slug);
  if (!schedule)
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-6">
        <PageViewPing slug={tournament.slug} />
        <Link href={`/t/${tournament.slug}`} className="text-primary underline">
          ← {tournament.name}
        </Link>
        <h1 className="text-4xl break-words">Écran géant</h1>
        <p role="status" className="rounded border border-muted bg-surface p-3">
          Écran disponible après la publication du planning.
        </p>
      </main>
    );
  return (
    <>
      <PageViewPing slug={tournament.slug} />
      <PresenterScreen slug={tournament.slug} data={screenData(tournament.name, schedule.snapshot)} />
    </>
  );
}

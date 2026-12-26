import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClosedNotice } from "@/components/live/ClosedWorkshop";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { WorkshopSheetPdf } from "@/components/pdf/PublicSheetPdf";
import { RecentResults } from "@/components/results/RecentResults";
import { QrBlock } from "@/components/public-schedule/QrBlock";
import { WorkshopSheet } from "@/components/public-schedule/WorkshopSheet";
import { SitePlanView } from "@/components/site-plan/SitePlanView";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { appBaseUrl } from "@/lib/app-url";
import { liveHeaderData } from "@/lib/live/header-data";
import { publicWorkshopPath, workshopSubset } from "@/lib/pdf/common";
import { recentResultsLabels } from "@/lib/results/recent-labels";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { versionLabel, workshopSheet } from "@/lib/schedule/views";

type Props = { params: Promise<{ slug: string; id: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, id } = await params;
  const { tournament, schedule } = await loadPublicSchedule(slug);
  const w = schedule?.snapshot.workshops.find((x) => x.id === id);
  return {
    title: w ? `Atelier ${w.label} — ${tournament.name}` : `Atelier — ${tournament.name}`,
    robots: { index: false, follow: false },
  };
}

export default async function PublicWorkshopPage({ params }: Props) {
  const { slug, id } = await params;
  if (!UUID.test(id)) notFound();
  const { tournament, schedule, plan } = await loadPublicSchedule(slug);
  const back = (
    <Link href={`/t/${tournament.slug}`} className="text-primary underline">
      ← {tournament.name}
    </Link>
  );
  if (!schedule) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-4 py-6">
        <PageViewPing slug={tournament.slug} />
        {back}
        <h1 className="text-4xl">Atelier</h1>
        <p role="status" className="rounded border border-muted bg-surface p-3">
          Planning pas encore publié.
        </p>
      </main>
    );
  }
  const sheet = workshopSheet(schedule.snapshot, id);
  if (!sheet) notFound();
  const path = publicWorkshopPath(tournament.slug, id);
  const base = appBaseUrl(process.env);

  return (
    <main className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col gap-4 px-4 py-6">
      <PageViewPing slug={tournament.slug} />
      {back}
      <LiveProvider slug={tournament.slug}>
        <ClosedNotice workshopId={id} />
        <h1 className="text-4xl break-words">{sheet.workshop.label}</h1>
        {sheet.workshop.locationLabel && <p className="text-muted">{sheet.workshop.locationLabel}</p>}
        <p className="text-sm text-muted">{versionLabel(schedule.version, schedule.publishedAt)}</p>
        <LiveHeader data={liveHeaderData(schedule.snapshot)} />
        <WorkshopSheet workshopId={id} steps={sheet.steps} />
        <RecentResults
          slug={tournament.slug}
          focus={{ workshopId: id }}
          labels={recentResultsLabels(schedule.snapshot)}
        />
      </LiveProvider>
      <WorkshopSheetPdf
        snapshot={workshopSubset(schedule.snapshot, id)}
        version={schedule.version}
        publishedAt={schedule.publishedAt}
        tournament={{
          name: tournament.name,
          location: tournament.location,
          dates: publicPeriod(tournament.startsOn, tournament.endsOn),
        }}
        url={base ? `${base}${path}` : null}
        workshopId={id}
        label={sheet.workshop.label}
      />
      {plan.imageUrl && (
        <section aria-labelledby="plan" className="flex flex-col gap-2">
          <h2 id="plan" className="text-2xl">
            Plan du site
          </h2>
          <SitePlanView imageUrl={plan.imageUrl} markers={plan.markers} highlightId={id} />
        </section>
      )}
      <QrBlock path={path} label={`atelier ${sheet.workshop.label}`} fileName={`qr-atelier-${id}`} />
    </main>
  );
}

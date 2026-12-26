import type { Metadata } from "next";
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
import { TournamentBar } from "@/components/public/TournamentBar";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { appBaseUrl } from "@/lib/app-url";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { liveHeaderData } from "@/lib/live/header-data";
import { publicWorkshopPath, workshopSubset } from "@/lib/pdf/common";
import { recentResultsLabels } from "@/lib/results/recent-labels";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { createServerSupabase } from "@/lib/supabase/server";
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
  const supabase = await createServerSupabase();
  const [{ tournament, schedule, plan }, { structure }] = await Promise.all([
    loadPublicSchedule(slug),
    loadTournamentBrandBySlug(supabase, slug),
  ]);
  if (!schedule) {
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        <PageViewPing slug={tournament.slug} />
        <TournamentBar slug={tournament.slug} name={tournament.name} current={null} />
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
          <SectionTitle as="h1">Atelier</SectionTitle>
          <p role="status" className="panel p-3">
            Planning pas encore publié.
          </p>
        </div>
      </main>
    );
  }
  const sheet = workshopSheet(schedule.snapshot, id);
  if (!sheet) notFound();
  const path = publicWorkshopPath(tournament.slug, id);
  const base = appBaseUrl(process.env);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={tournament.slug} />
      <TournamentBar slug={tournament.slug} name={tournament.name} current={null} />
      <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 px-4 py-8">
        <LiveProvider slug={tournament.slug}>
          <ClosedNotice workshopId={id} />
          <SectionTitle as="h1" className="break-words">
            {sheet.workshop.label}
          </SectionTitle>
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
            structureLogoUrl: structure?.url ?? null,
          }}
          url={base ? `${base}${path}` : null}
          workshopId={id}
          label={sheet.workshop.label}
        />
        {plan.imageUrl && (
          <section aria-labelledby="plan" className="flex flex-col gap-3">
            <SectionTitle id="plan">Plan du site</SectionTitle>
            <SitePlanView imageUrl={plan.imageUrl} markers={plan.markers} highlightId={id} />
          </section>
        )}
        <QrBlock path={path} label={`atelier ${sheet.workshop.label}`} fileName={`qr-atelier-${id}`} />
      </div>
    </main>
  );
}

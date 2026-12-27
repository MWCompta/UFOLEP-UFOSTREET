import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamLive } from "@/components/gamification/TeamLive";
import { TeamSheetPdf } from "@/components/pdf/PublicSheetPdf";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { NextStation } from "@/components/public-schedule/NextStation";
import { QrBlock } from "@/components/public-schedule/QrBlock";
import { TeamItinerary } from "@/components/public-schedule/TeamItinerary";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { TournamentBar } from "@/components/public/TournamentBar";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { appBaseUrl } from "@/lib/app-url";
import { loadTournamentBrandBySlug } from "@/lib/brand/tournament-brand";
import { liveHeaderData } from "@/lib/live/header-data";
import { publicTeamPath, teamSubset } from "@/lib/pdf/common";
import { recentResultsLabels } from "@/lib/results/recent-labels";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { createServerSupabase } from "@/lib/supabase/server";
import { publicPeriod } from "@/lib/tournaments/upcoming";
import { teamItinerary, versionLabel } from "@/lib/schedule/views";

type Props = { params: Promise<{ slug: string; numero: string }> };

const parseNumber = (v: string) => (/^[1-9]\d{0,5}$/.test(v) ? Number(v) : null);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, numero } = await params;
  const { tournament, schedule } = await loadPublicSchedule(slug);
  const n = parseNumber(numero);
  const team = n === null || !schedule ? null : schedule.snapshot.teams.find((t) => t.number === n);
  return {
    title: team ? `Équipe n° ${team.number} ${team.name} — ${tournament.name}` : `Équipe — ${tournament.name}`,
    robots: { index: false, follow: false },
  };
}

export default async function PublicTeamPage({ params }: Props) {
  const { slug, numero } = await params;
  const n = parseNumber(numero);
  if (n === null) notFound();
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
          <SectionTitle as="h1">Équipe n° {n}</SectionTitle>
          <p role="status" className="panel p-3">
            Planning pas encore publié.
          </p>
        </div>
      </main>
    );
  }
  const it = teamItinerary(schedule.snapshot, n);
  const teamId = schedule.snapshot.teams.find((t) => t.number === n)?.teamId;
  if (!it || !teamId) notFound();
  const path = publicTeamPath(tournament.slug, n);
  const base = appBaseUrl(process.env);

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={tournament.slug} />
      <TournamentBar slug={tournament.slug} name={tournament.name} current={null} />
      <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-4 px-4 py-8">
        <SectionTitle as="h1" className="break-words">
          Équipe n° {it.team.number} {it.team.name}
        </SectionTitle>
        <p className="text-muted">{it.team.categoryLabel}</p>
        <p className="text-sm text-muted">{versionLabel(schedule.version, schedule.publishedAt)}</p>
        <LiveProvider slug={tournament.slug}>
          <TeamLive
            slug={tournament.slug}
            teamId={teamId}
            labels={recentResultsLabels(schedule.snapshot)}
            card={{
              name: it.team.name,
              number: it.team.number,
              category: it.team.categoryLabel,
              tournament: tournament.name,
              structureLogoUrl: structure?.url ?? null,
            }}
          >
            <LiveHeader data={liveHeaderData(schedule.snapshot)} />
            <NextStation steps={it.steps} plan={{ imageUrl: plan.imageUrl, markers: plan.markers }} />
          </TeamLive>
          <TeamItinerary steps={it.steps} />
        </LiveProvider>
        <TeamSheetPdf
          snapshot={teamSubset(schedule.snapshot, n)}
          version={schedule.version}
          publishedAt={schedule.publishedAt}
          tournament={{
            name: tournament.name,
            location: tournament.location,
            dates: publicPeriod(tournament.startsOn, tournament.endsOn),
            structureLogoUrl: structure?.url ?? null,
          }}
          url={base ? `${base}${path}` : null}
          teamNumber={n}
        />
        <QrBlock path={path} label={`équipe n° ${n}`} fileName={`qr-equipe-${n}`} />
      </div>
    </main>
  );
}

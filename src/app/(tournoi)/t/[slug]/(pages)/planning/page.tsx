import type { Metadata } from "next";
import Link from "next/link";
import { TournamentBar } from "@/components/public/TournamentBar";
import { QrBlock } from "@/components/public-schedule/QrBlock";
import { ScheduleGrid } from "@/components/public-schedule/ScheduleGrid";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { SitePlanView } from "@/components/site-plan/SitePlanView";
import { PageViewPing } from "@/components/stats/PageViewPing";
import { loadPublicSchedule } from "@/lib/schedule/public-load";
import { liveHeaderData } from "@/lib/live/header-data";
import { versionLabel } from "@/lib/schedule/views";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ categorie?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const { tournament } = await loadPublicSchedule(slug);
  return { title: `Planning — ${tournament.name}` };
}

export default async function PublicPlanningPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { categorie } = await searchParams;
  const { tournament, schedule, plan } = await loadPublicSchedule(slug);
  if (!schedule) {
    return (
      <main className="flex min-w-0 flex-1 flex-col">
        <PageViewPing slug={tournament.slug} />
        <TournamentBar slug={tournament.slug} name={tournament.name} current="planning" />
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-8">
          <SectionTitle as="h1">Planning</SectionTitle>
          <p role="status" className="panel p-3">
            Planning pas encore publié.
          </p>
        </div>
      </main>
    );
  }

  const { snapshot } = schedule;
  const requested = typeof categorie === "string" ? categorie : null;
  const categoryId = snapshot.categories.some((c) => c.id === requested) ? requested : null;
  const link = (id: string | null) => `/t/${tournament.slug}/planning${id ? `?categorie=${id}` : ""}`;
  const chip = (on: boolean) =>
    `flex min-h-11 items-center border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "bg-primary text-secondary" : "bg-background text-text"
    }`;

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <PageViewPing slug={tournament.slug} />
      <TournamentBar slug={tournament.slug} name={tournament.name} current="planning" />
      <div className="mx-auto flex w-full max-w-5xl min-w-0 flex-col gap-4 px-4 py-8">
        <SectionTitle as="h1" className="break-words">
          <span className="brush">Planning</span> : {tournament.name}
        </SectionTitle>
        <p className="text-sm text-muted">{versionLabel(schedule.version, schedule.publishedAt)}</p>

        {snapshot.categories.length > 1 && (
          <nav aria-label="Filtrer par catégorie" className="flex flex-wrap gap-2">
            <Link
              href={link(null)}
              aria-current={categoryId === null ? "page" : undefined}
              className={chip(categoryId === null)}
            >
              Toutes
            </Link>
            {snapshot.categories.map((c) => (
              <Link
                key={c.id}
                href={link(c.id)}
                aria-current={categoryId === c.id ? "page" : undefined}
                className={chip(categoryId === c.id)}
              >
                {c.label}
              </Link>
            ))}
          </nav>
        )}

        <LiveProvider slug={tournament.slug}>
          <LiveHeader data={liveHeaderData(snapshot)} />
          <ScheduleGrid snapshot={snapshot} categoryId={categoryId} />
        </LiveProvider>

        {plan.imageUrl && (
          <section aria-labelledby="plan" className="flex max-w-2xl flex-col gap-3">
            <SectionTitle id="plan" className="scroll-mt-4">
              Plan du site
            </SectionTitle>
            <SitePlanView imageUrl={plan.imageUrl} markers={plan.markers} />
          </section>
        )}

        <QrBlock
          path={`/t/${tournament.slug}/planning`}
          label={`planning ${tournament.name}`}
          fileName={`qr-planning-${tournament.slug}`}
        />
      </div>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { QrBlock } from "@/components/public-schedule/QrBlock";
import { ScheduleGrid } from "@/components/public-schedule/ScheduleGrid";
import { LiveHeader } from "@/components/live/LiveHeader";
import { LiveProvider } from "@/components/live/LiveProvider";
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
        <h1 className="text-4xl">Planning</h1>
        <p role="status" className="rounded border border-muted bg-surface p-3">
          Planning pas encore publié.
        </p>
      </main>
    );
  }

  const { snapshot } = schedule;
  const requested = typeof categorie === "string" ? categorie : null;
  const categoryId = snapshot.categories.some((c) => c.id === requested) ? requested : null;
  const link = (id: string | null) => `/t/${tournament.slug}/planning${id ? `?categorie=${id}` : ""}`;
  const chip = (on: boolean) =>
    `rounded border border-primary px-3 py-2 text-sm font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      on ? "bg-primary text-on-primary" : "text-primary"
    }`;

  return (
    <main className="mx-auto flex w-full max-w-5xl min-w-0 flex-1 flex-col gap-4 px-4 py-6">
      <PageViewPing slug={tournament.slug} />
      {back}
      <h1 className="text-4xl break-words">Planning : {tournament.name}</h1>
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
        <section aria-labelledby="plan" className="flex max-w-2xl flex-col gap-2">
          <h2 id="plan" className="text-2xl">
            Plan du site
          </h2>
          <SitePlanView imageUrl={plan.imageUrl} markers={plan.markers} />
        </section>
      )}

      <QrBlock
        path={`/t/${tournament.slug}/planning`}
        label={`planning ${tournament.name}`}
        fileName={`qr-planning-${tournament.slug}`}
      />
    </main>
  );
}

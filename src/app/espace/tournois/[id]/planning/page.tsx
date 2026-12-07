import Link from "next/link";
import { PlanningWorkspaceLoader } from "@/components/schedule/PlanningWorkspaceLoader";
import { loadScheduleContext } from "@/lib/schedule/load";

export default async function PlanningPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await loadScheduleContext(id);
  const schedulable = ctx.teams.filter((t) => t.status === "confirmed" || t.status === "present").length;

  return (
    <>
      <p className="text-sm">
        Le planning se calcule dans votre navigateur : la génération peut prendre quelques secondes. Seules les équipes
        confirmées ou présentes sont planifiées ({schedulable} équipe{schedulable > 1 ? "s" : ""}) ; une équipe passée
        forfait reste au planning.
      </p>
      {ctx.categories.length === 0 || ctx.workshops.length === 0 ? (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          Ajoutez d&apos;abord des{" "}
          <Link href={`/espace/tournois/${id}/categories`} className="text-primary underline">
            catégories
          </Link>{" "}
          et des{" "}
          <Link href={`/espace/tournois/${id}/ateliers`} className="text-primary underline">
            ateliers
          </Link>
          .
        </p>
      ) : (
        <PlanningWorkspaceLoader
          tournament={{
            id: ctx.tournament.id,
            name: ctx.tournament.name,
            slug: ctx.tournament.slug,
            status: ctx.tournament.status,
            startsOn: ctx.tournament.startsOn,
            endsOn: ctx.tournament.endsOn,
            ruptures: ctx.tournament.ruptures,
            storyChallenge: ctx.tournament.storyChallenge,
          }}
          teams={ctx.teams}
          workshops={ctx.workshops}
          categories={ctx.categories}
          draft={ctx.draft}
          revision={ctx.revision}
          publishedVersion={ctx.publishedVersion}
          publishedAt={ctx.publishedAt}
          publishedRevision={ctx.publishedRevision}
          status={ctx.status}
        />
      )}
    </>
  );
}

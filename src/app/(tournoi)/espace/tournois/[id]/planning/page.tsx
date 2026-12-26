import Link from "next/link";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { canTransition, type TournamentStatus } from "@/domain/tournament/status";
import { PlanningWorkspaceLoader } from "@/components/schedule/PlanningWorkspaceLoader";
import { loadScheduleContext } from "@/lib/schedule/load";
import { startTournament } from "./actions";

export default async function PlanningPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const ctx = await loadScheduleContext(id);
  // Démarrage : planning publié à jour et transition permise (la saisie des résultats s'ouvre).
  const canStart =
    ctx.status === "published" &&
    ctx.publishedAt !== null &&
    canTransition(ctx.tournament.status as TournamentStatus, "in_progress");
  const schedulable = ctx.teams.filter((t) => t.status === "confirmed" || t.status === "present").length;

  return (
    <>
      {ok === "demarre" ? (
        <p role="status" className="rounded border border-primary bg-surface p-3 text-sm">
          Tournoi démarré : la saisie des résultats est ouverte.
        </p>
      ) : (
        <TournamentFlash erreur={erreur} ok={ok} />
      )}
      {canStart && (
        <form action={startTournament} className="flex flex-col gap-2 rounded border border-primary bg-surface p-3">
          <input type="hidden" name="id" value={id} />
          <p className="text-sm">
            Le planning publié est à jour. Démarrer le tournoi ouvre la saisie des résultats (animateur·rices et table
            de marque).
          </p>
          <Button className="self-start">Démarrer le tournoi</Button>
        </form>
      )}
      {ctx.publishedAt !== null &&
        (ctx.tournament.status === "in_progress" || ctx.tournament.status === "finished") && (
          <Link
            href={`/staff/table?t=${id}`}
            className="self-start rounded border border-primary px-4 py-2 font-semibold text-primary"
          >
            Ouvrir la table de marque
          </Link>
        )}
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
          groups={ctx.groups}
          draft={ctx.draft}
          revision={ctx.revision}
          publishedVersion={ctx.publishedVersion}
          publishedAt={ctx.publishedAt}
          publishedRevision={ctx.publishedRevision}
          status={ctx.status}
          rest={ctx.rest}
        />
      )}
    </>
  );
}

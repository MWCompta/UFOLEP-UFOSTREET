import Link from "next/link";
import { TournamentWall, tournamentPeriod } from "@/components/espace/TournamentWall";
import { Button, buttonClass } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { StatusTag } from "@/components/ui/StatusTag";
import type { TournamentProgress } from "@/lib/espace/dashboard";
import type { TournamentRow } from "@/lib/tournaments/access";
import { nextStep, type PrepStep } from "@/lib/tournaments/preparation";

/** Action proposée pour chaque étape à faire. */
const NEXT_ACTION: Record<PrepStep["key"], string> = {
  categories: "Ajouter une catégorie",
  workshops: "Ajouter un atelier",
  format: "Choisir le format",
  registration: "Paramétrer les inscriptions",
  schedule: "Publier le planning",
};
const PREPARING = new Set(["draft", "registration_open", "registration_closed"]);
import { duplicateTournament } from "@/app/(site)/espace/tournois/actions";

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

/**
 * Carte d'un tournoi (Mon espace, Mes tournois) : affiche ou logo UFOSTREET sur le mur, date en grand,
 * statut, préparation n/5 et prochaine étape (sauf archivé), Ouvrir / Page publique, duplication.
 * Affiche introuvable : retirée, le mur et la date restent.
 */
export function TournamentCard({
  tournament: t,
  teams,
  progress,
  posterUrl,
}: {
  tournament: TournamentRow;
  teams: number;
  progress?: TournamentProgress;
  posterUrl: string | null;
}) {
  const titleId = `carte-${t.id}`;
  const steps = progress?.steps ?? null;
  const done = steps?.filter((s) => s.done).length ?? 0;
  const next = steps ? nextStep(steps) : null;
  const period = tournamentPeriod(t.starts_on, t.ends_on);

  return (
    <article aria-labelledby={titleId} className="panel flex min-w-0 flex-col">
      <TournamentWall startsOn={t.starts_on} posterUrl={posterUrl} posterAlt={`Affiche du tournoi ${t.name}`} />
      <div className="flex flex-1 flex-col gap-2.5 px-4 pt-4 pb-4">
        <StatusTag status={t.status} className="self-start" />
        <h3 id={titleId} className="font-heading text-3xl leading-none font-normal break-words">
          <Link href={`/espace/tournois/${t.id}/infos`} className="hover:underline focus-visible:outline-4 focus-visible:outline-accent">
            {t.name}
          </Link>
        </h3>
        <p className="text-sm text-muted">
          {period}
          {t.location ? ` · ${t.location}` : ""} · {plural(teams, "équipe")}
        </p>
        {steps && (
          <>
            <div className="flex flex-col gap-1">
              <p className="flex justify-between text-xs font-bold uppercase">
                <span>Préparation</span>
                <span>
                  {done} / {steps.length}
                </span>
              </p>
              <div aria-hidden="true" className="h-3 border-2 border-primary bg-background">
                <div className="h-full bg-secondary" style={{ width: `${(done / steps.length) * 100}%` }} />
              </div>
            </div>
            {next ? (
              <p className="text-sm">
                <strong>Prochaine étape :</strong>{" "}
                <Link href={next.href} className="underline">
                  {NEXT_ACTION[next.key]}
                </Link>
              </p>
            ) : progress?.facts.qualificationPending ? (
              <p className="text-sm">
                <strong>Prochaine étape :</strong>{" "}
                <Link href={`/espace/tournois/${t.id}/resultats`} className="underline">
                  Confirmer la qualification nationale
                </Link>
              </p>
            ) : (
              PREPARING.has(t.status) && <p className="text-sm font-semibold">Tout est prêt</p>
            )}
          </>
        )}
        <div className="mt-auto flex flex-wrap gap-2.5 pt-1.5">
          <Link href={`/espace/tournois/${t.id}/infos`} aria-describedby={titleId} className={buttonClass("secondary")}>
            Ouvrir
          </Link>
          {t.status !== "draft" && (
            <Link href={`/t/${t.slug}`} aria-describedby={titleId} className={buttonClass("neutral")}>
              Page publique
            </Link>
          )}
        </div>
        <details>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold underline">Dupliquer</summary>
          <form action={duplicateTournament} className="mt-2 flex flex-col gap-2">
            <input type="hidden" name="sourceId" value={t.id} />
            <Field label="Nouveau nom">
              <TextInput name="name" required minLength={3} maxLength={120} defaultValue={`${t.name} (copie)`} />
            </Field>
            <Field label="Début">
              <TextInput type="date" name="startsOn" required />
            </Field>
            <Field label="Fin">
              <TextInput type="date" name="endsOn" required />
            </Field>
            <Button className="self-start">Dupliquer</Button>
          </form>
        </details>
      </div>
    </article>
  );
}

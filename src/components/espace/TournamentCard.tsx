import Link from "next/link";
import { StructureImage } from "@/components/theme/StructureImage";
import { Button, buttonClass } from "@/components/ui/Button";
import { Field, TextInput } from "@/components/ui/Field";
import { StatusTag } from "@/components/ui/StatusTag";
import { BRAND } from "@/lib/brand/assets";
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

const dayFr = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", timeZone: "UTC" });
const monthFr = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" });
const dateFr = new Intl.DateTimeFormat("fr-FR", { timeZone: "UTC" });
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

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
  const period =
    t.starts_on === t.ends_on
      ? dateFr.format(utc(t.starts_on))
      : `${dateFr.format(utc(t.starts_on))} – ${dateFr.format(utc(t.ends_on))}`;

  return (
    <article aria-labelledby={titleId} className="panel flex min-w-0 flex-col">
      <div className="bg-wall relative flex h-36 items-end overflow-hidden px-3.5 py-3">
        {posterUrl ? (
          <StructureImage
            src={posterUrl}
            alt={`Affiche du tournoi ${t.name}`}
            className="absolute top-3 right-3.5 h-32 w-24 rotate-3 border-2 border-white object-cover"
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={BRAND.ufostreet.white} alt="" className="absolute top-5 right-3.5 h-16 w-auto max-w-[45%] object-contain opacity-90" />
        )}
        <p className="relative flex max-w-[60%] flex-col gap-0.5 font-heading leading-none">
          <span className="text-5xl text-secondary">{dayFr.format(utc(t.starts_on))}</span>
          <span className="text-xl text-on-primary">{monthFr.format(utc(t.starts_on))}</span>
        </p>
      </div>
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

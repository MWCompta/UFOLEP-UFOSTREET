import { FinishTournament } from "@/components/closure/FinishTournament";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextArea, TextInput } from "@/components/ui/Field";
import { PublicLink } from "@/components/espace/PublicLink";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import {
  canTransition,
  STATUS_LABELS,
  TOURNAMENT_STATUSES,
} from "@/domain/tournament/status";
import { loadClosure } from "@/lib/closure/load";
import { finishWarnings } from "@/lib/closure/results";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { EVENT_TYPE_OPTIONS } from "../../event-types";
import { changeTournamentStatus, finishTournament, updateTournamentInfos } from "../actions";

/** Avertissements de fin de tournoi (rien n'est bloqué). */
async function closureWarnings(slug: string): Promise<string[]> {
  const { closure } = await loadClosure(slug);
  return closure ? finishWarnings(closure.units) : ["Aucun planning publié : aucun résultat ne sera affiché."];
}

export default async function InfosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  // En cours : « Terminé » passe par le bouton avec avertissement, pas par le choix de statut.
  const running = t.status === "in_progress";
  const nextStatuses = TOURNAMENT_STATUSES.filter(
    (s) => canTransition(t.status, s) && !(running && s === "finished"),
  );
  const warnings = running ? await closureWarnings(t.slug) : null;

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />

      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-xl">Statut</h2>
        <p>
          Statut actuel : <strong>{STATUS_LABELS[t.status]}</strong>
        </p>
        {warnings && <FinishTournament tournamentId={t.id} warnings={warnings} finishTournament={finishTournament} />}
        {nextStatuses.length === 0 ? (
          !warnings && <p className="text-sm text-muted">Aucun changement de statut possible.</p>
        ) : (
          <form action={changeTournamentStatus} className="flex flex-wrap gap-2">
            <input type="hidden" name="id" value={t.id} />
            {nextStatuses.map((s) => (
              <Button key={s} name="status" value={s} variant="secondary">
                Passer à « {STATUS_LABELS[s]} »
              </Button>
            ))}
          </form>
        )}
      </section>

      <PublicLink tournamentId={t.id} slug={t.slug} />
      {t.status === "draft" && (
        <p className="text-sm text-muted">Ce lien ne sera visible du public qu&apos;après l&apos;ouverture des inscriptions.</p>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="font-heading text-xl">Informations</h2>
        <form action={updateTournamentInfos} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={t.id} />
          <Field label="Nom du tournoi">
            <TextInput name="name" required minLength={3} maxLength={120} defaultValue={t.name} />
          </Field>
          <Field label="Type d'événement">
            <Select name="eventType" defaultValue={t.event_type}>
              {EVENT_TYPE_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Début">
              <TextInput type="date" name="startsOn" required defaultValue={t.starts_on} />
            </Field>
            <Field label="Fin">
              <TextInput type="date" name="endsOn" required defaultValue={t.ends_on} />
            </Field>
          </div>
          <Field label="Lieu">
            <TextInput name="location" maxLength={200} defaultValue={t.location} />
          </Field>
          <Field label="Description">
            <TextArea name="description" rows={4} maxLength={2000} defaultValue={t.description} />
          </Field>
          <Button className="self-start">Enregistrer</Button>
        </form>
      </section>
    </>
  );
}

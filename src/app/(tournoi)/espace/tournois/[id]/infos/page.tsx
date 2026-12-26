import { FinishTournament } from "@/components/closure/FinishTournament";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextArea, TextInput } from "@/components/ui/Field";
import { ArchivedNotice } from "@/components/espace/ArchivedBanner";
import { DeleteTournament } from "@/components/espace/DeleteTournament";
import { NationalQualifierField } from "@/components/espace/NationalQualifierField";
import { PublicLink } from "@/components/espace/PublicLink";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { VisualsEditor } from "@/components/visuals/VisualsEditor";
import Link from "next/link";
import { canDelete, manualStatusTargets, STATUS_LABELS } from "@/domain/tournament/status";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { visualPublicUrl } from "@/lib/visuals/paths";
import { EVENT_TYPE_OPTIONS } from "@/app/(site)/espace/tournois/event-types";
import { changeTournamentStatus, finishTournament, updateTournamentInfos } from "../actions";

/** Équipes et joueur·ses qu'une suppression emporterait (null : comptage illisible). */
async function registeredCounts(tournamentId: string) {
  const supabase = await createServerSupabase();
  const [teams, players] = await Promise.all([
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", tournamentId),
    supabase
      .from("players")
      .select("id, teams!inner(tournament_id)", { count: "exact", head: true })
      .eq("teams.tournament_id", tournamentId),
  ]);
  const error = teams.error ?? players.error;
  if (error) console.error("comptage des inscrits", tournamentId, error.message);
  return { teamCount: teams.error ? null : teams.count, playerCount: players.error ? null : players.count };
}

export default async function InfosPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string; visuels?: string }>;
}) {
  const { id } = await params;
  const { erreur, ok, visuels } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  // En cours : « Terminé » passe par le bouton avec avertissement ; « Archivé » par l'onglet Résultats.
  const running = t.status === "in_progress";
  const finished = t.status === "finished";
  const archived = t.status === "archived";
  const nextStatuses = manualStatusTargets(t.status);
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const counts = canDelete(t.status) ? await registeredCounts(t.id) : null;

  return (
    <>
      <TournamentFlash erreur={erreur} ok={ok} />
      {visuels === "echec" && !archived && (
        <p role="alert" className="rounded border border-primary bg-surface p-3 text-sm">
          Le tournoi est créé, mais l&apos;envoi des visuels a échoué :{" "}
          <a href="#visuels" className="font-semibold underline">
            réessayez ici
          </a>
          .
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-xl">Statut</h2>
        <p>
          Statut actuel : <strong>{STATUS_LABELS[t.status]}</strong>
        </p>
        {running && <FinishTournament tournamentId={t.id} slug={t.slug} finishTournament={finishTournament} />}
        {finished && (
          <p className="text-sm">
            Pour archiver le tournoi, ouvrez l&apos;onglet{" "}
            <Link href={`/espace/tournois/${t.id}/resultats`} className="text-primary underline">
              Résultats
            </Link>
            .
          </p>
        )}
        {nextStatuses.length === 0 ? (
          !running && !finished && <p className="text-sm text-muted">Aucun changement de statut possible.</p>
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
        {archived && <ArchivedNotice />}
        <form action={updateTournamentInfos} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={t.id} />
          {/* Tournoi archivé : lecture seule (l'action refuse aussi, ARCHIVED). */}
          <fieldset disabled={archived} className="contents">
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
            <NationalQualifierField value={t.settings.nationalQualifier} disabled={archived} />
            <Field label="Lieu">
              <TextInput name="location" maxLength={200} defaultValue={t.location} />
            </Field>
            <Field label="Description">
              <TextArea name="description" rows={4} maxLength={2000} defaultValue={t.description} />
            </Field>
          </fieldset>
          <Button className="self-start" disabled={archived}>
            Enregistrer
          </Button>
        </form>
      </section>

      <section id="visuels" className="flex scroll-mt-4 flex-col gap-3">
        <h2 className="font-heading text-xl">
          Visuels <span className="font-body text-sm text-muted">facultatifs</span>
        </h2>
        <VisualsEditor
          tournamentId={t.id}
          structureName={t.structureName}
          logoPath={t.structureLogoPath}
          logoUrl={visualPublicUrl(base, t.structureLogoPath)}
          posterUrl={visualPublicUrl(base, t.posterImagePath)}
          posterPdfUrl={visualPublicUrl(base, t.posterPdfPath)}
          readOnly={archived}
        />
      </section>

      {counts && <DeleteTournament tournamentId={t.id} name={t.name} status={t.status} {...counts} />}
    </>
  );
}

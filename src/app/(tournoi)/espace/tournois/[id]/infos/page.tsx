import { FinishTournament } from "@/components/closure/FinishTournament";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Select, TextArea, TextInput, YesNo } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { ArchivedNotice } from "@/components/espace/ArchivedBanner";
import { DeleteTournament } from "@/components/espace/DeleteTournament";
import { NATIONAL_QUALIFIER_HINT, NATIONAL_QUALIFIER_QUESTION } from "@/components/espace/NationalQualifierField";
import { PublicLink } from "@/components/espace/PublicLink";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { NOTICE } from "@/components/ui/Notice";
import { VisualsEditor } from "@/components/visuals/VisualsEditor";
import Link from "next/link";
import { canDelete, manualStatusTargets, STATUS_LABELS } from "@/domain/tournament/status";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { visualPublicUrl } from "@/lib/visuals/paths";
import { EVENT_TYPE_OPTIONS } from "@/app/(site)/espace/tournois/event-types";
import { changeTournamentStatus, finishTournament, updateTournamentInfos } from "../actions";

/** Équipes, joueur·ses et joueur·ses seul·es disponibles qu'une suppression emporterait (null : comptage illisible). */
async function registeredCounts(tournamentId: string) {
  const supabase = await createServerSupabase();
  const [teams, players, solos] = await Promise.all([
    supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", tournamentId),
    supabase
      .from("players")
      .select("id, teams!inner(tournament_id)", { count: "exact", head: true })
      .eq("teams.tournament_id", tournamentId),
    supabase
      .from("free_agents")
      .select("id", { count: "exact", head: true })
      .eq("tournament_id", tournamentId)
      .eq("status", "available"),
  ]);
  const error = teams.error ?? players.error ?? solos.error;
  if (error) console.error("comptage des inscrits", tournamentId, error.message);
  return {
    teamCount: teams.error ? null : teams.count,
    playerCount: players.error ? null : players.count,
    soloCount: solos.error ? null : solos.count,
  };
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
        <p role="alert" className={NOTICE.alert}>
          Le tournoi est créé, mais l&apos;envoi des visuels a échoué :{" "}
          <a href="#visuels" className="underline">
            réessayez ici
          </a>
          .
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card className="flex flex-col items-start gap-3">
          <SectionTitle>Statut</SectionTitle>
          <p>
            Statut actuel : <strong className="font-heading text-2xl font-normal tracking-wide">{STATUS_LABELS[t.status]}</strong>
          </p>
          {running && <FinishTournament tournamentId={t.id} slug={t.slug} finishTournament={finishTournament} />}
          {finished && (
            <p className="text-sm">
              Pour archiver le tournoi, ouvrez l&apos;onglet{" "}
              <Link href={`/espace/tournois/${t.id}/resultats`} className="font-semibold underline">
                Résultats
              </Link>
              .
            </p>
          )}
          {nextStatuses.length === 0 ? (
            !running && !finished && <p className="text-sm text-muted">Aucun changement de statut possible.</p>
          ) : (
            <form action={changeTournamentStatus} className="flex flex-wrap gap-3">
              <input type="hidden" name="id" value={t.id} />
              {nextStatuses.map((s) => (
                <Button key={s} name="status" value={s} variant="secondary">
                  Passer à « {STATUS_LABELS[s]} »
                </Button>
              ))}
            </form>
          )}
        </Card>

        <Card className="flex flex-col gap-3">
          <PublicLink tournamentId={t.id} slug={t.slug} />
          {t.status === "draft" && (
            <p className="text-sm text-muted">Ce lien ne sera visible du public qu&apos;après l&apos;ouverture des inscriptions.</p>
          )}
        </Card>
      </div>

      <Card className="flex flex-col gap-4">
        <SectionTitle>Informations</SectionTitle>
        {archived && <ArchivedNotice />}
        <form action={updateTournamentInfos} className="flex flex-col gap-4">
          <input type="hidden" name="id" value={t.id} />
          {/* Tournoi archivé : lecture seule (l'action refuse aussi, ARCHIVED). */}
          <fieldset disabled={archived} className="contents">
            <div className="grid gap-4 sm:grid-cols-2">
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
              <Field label="Début">
                <TextInput type="date" name="startsOn" required defaultValue={t.starts_on} />
              </Field>
              <Field label="Fin">
                <TextInput type="date" name="endsOn" required defaultValue={t.ends_on} />
              </Field>
            </div>
            <YesNo
              name="nationalQualifier"
              label={NATIONAL_QUALIFIER_QUESTION}
              hint={NATIONAL_QUALIFIER_HINT}
              value={t.settings.nationalQualifier}
              required
            />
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
      </Card>

      <section id="visuels" className="panel flex scroll-mt-4 flex-col gap-3 p-5">
        <SectionTitle>
          Visuels <span className="font-body text-sm text-muted normal-case">facultatifs</span>
        </SectionTitle>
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

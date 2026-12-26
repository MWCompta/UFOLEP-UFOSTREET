import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TeamStatusButtons } from "@/components/espace/TeamStatusButtons";
import { TeamStatusTag } from "@/components/espace/TeamStatusTag";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import { TeamGamification } from "@/components/gamification/TeamGamification";
import { LiveProvider } from "@/components/live/LiveProvider";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { PlayerLoyaltyBadges } from "@/components/loyalty/LoyaltyBadge";
import { ELIGIBILITY_MESSAGES } from "@/domain/tournament/eligibility";
import { readPlayerBadges } from "@/lib/loyalty/badges";
import { AFFILIATION_LABELS, AFFILIATIONS, type Affiliation } from "@/lib/registration/forms";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";
import { NO_REFERENT_LABEL, teamWarnings, toCategoryRule, type TeamStatus } from "@/lib/tournaments/teams";
import { saveBonusPoints, savePlayer, saveTeam, waiveEligibility } from "../actions";

type PlayerRow = {
  id: string;
  last_name: string;
  first_name: string;
  birth_date: string;
  gender: "F" | "M" | "X" | null;
  street_number: string | null;
  street: string;
  postal_code: string;
  city: string;
  parental_consent: boolean;
  image_consent: boolean;
  affiliation: Affiliation;
  licence_number: string | null;
  eligibility_waiver: string | null;
};

const attestedAt = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

const PLAYER_COLUMNS =
  "id, last_name, first_name, birth_date, gender, street_number, street, postal_code, city, parental_consent, image_consent, affiliation, licence_number, eligibility_waiver";

export default async function TeamPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; teamId: string }>;
  searchParams: Promise<{ erreur?: string; ok?: string }>;
}) {
  const { id, teamId } = await params;
  const { erreur, ok } = await searchParams;
  const { tournament: t } = await requireTournamentManager(id);
  if (!z.string().uuid().safeParse(teamId).success) notFound();

  const supabase = await createServerSupabase();
  const [teamRes, catsRes, playersRes, badges] = await Promise.all([
    supabase
      .from("teams")
      .select(
        "id, number, name, organization, referent_name, referent_email, referent_phone, status, category_id, bonus_points, registered_via, consent_attested_at",
      )
      .eq("id", teamId)
      .eq("tournament_id", id)
      .maybeSingle(),
    supabase
      .from("tournament_categories")
      .select("id, label, birth_year_min, birth_year_max, gender_rule")
      .eq("tournament_id", id)
      .order("sort_order"),
    supabase.from("players").select(PLAYER_COLUMNS).eq("team_id", teamId).order("created_at").order("last_name"),
    readPlayerBadges(supabase, id),
  ]);
  const team = teamRes.data;
  if (!team) notFound();
  const categories = catsRes.data ?? [];
  const players = (playersRes.data ?? []) as PlayerRow[];
  const category = categories.find((c) => c.id === team.category_id);
  const warnings = category
    ? teamWarnings(
        players.map((p) => ({
          id: p.id,
          birthDate: p.birth_date,
          gender: p.gender,
          eligibilityWaiver: p.eligibility_waiver,
        })),
        toCategoryRule(category),
        new Date(),
      )
    : [];
  const warningByPlayer = new Map(warnings.map((w) => [w.playerId, w.issues]));
  const status = team.status as TeamStatus;

  return (
    <>
      <Link
        href={`/espace/tournois/${t.id}/equipes`}
        className="flex min-h-11 w-fit items-center gap-1 text-sm font-semibold underline print:hidden"
      >
        <span aria-hidden="true">←</span> Retour aux équipes
      </Link>
      <TournamentFlash erreur={erreur} ok={ok} />

      <header className="panel flex">
        <div aria-hidden="true" className="bg-wall flex w-20 shrink-0 flex-col items-center justify-center font-heading leading-none text-secondary print:border-r-2 print:border-primary print:bg-transparent print:bg-none print:text-text">
          <span className="text-sm">N°</span> <span className="text-5xl">{team.number ?? "—"}</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-heading text-4xl leading-none break-words">
              <span className="sr-only">{team.number !== null ? `N° ${team.number} · ` : ""}</span>
              {team.name}
            </h2>
            <TeamStatusTag status={status} />
          </div>
          <p className="text-sm text-muted">
            {category?.label ?? "Catégorie inconnue"} · inscrite{" "}
            {team.registered_via === "onsite" ? "sur place" : team.registered_via === "import" ? "par import" : team.registered_via === "free_agents" ? "depuis les joueur·ses seul·es" : "en ligne"}
          </p>
          <p className="text-sm">
            Attestation d&apos;autorisation parentale (responsables légaux des mineur·es) :{" "}
            {team.consent_attested_at ? `cochée le ${attestedAt.format(new Date(team.consent_attested_at))}` : "non enregistrée"}
          </p>
          <TeamStatusButtons tournamentId={t.id} teamId={team.id} teamName={team.name} status={status} from="fiche" />
        </div>
      </header>

      {/* Mêmes badges, défis et trophées que la page publique de l'équipe (rien pour un brouillon). */}
      {t.status !== "draft" && (
        <LiveProvider slug={t.slug}>
          <TeamGamification slug={t.slug} teamId={team.id} heading="h3" />
        </LiveProvider>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="equipe-h">
        <h3 id="equipe-h" className="font-heading text-xl">
          Équipe et référent·e
        </h3>
        <form action={saveTeam} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="teamId" value={team.id} />
          <Field label="Nom de l'équipe">
            <TextInput name="name" defaultValue={team.name} required minLength={2} maxLength={60} />
          </Field>
          <Field label="Catégorie">
            <Select name="categoryId" defaultValue={team.category_id} required>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Structure">
            <TextInput name="organization" defaultValue={team.organization} maxLength={120} />
          </Field>
          {team.registered_via === "free_agents" ? (
            <p className="text-sm sm:col-span-2">{NO_REFERENT_LABEL}</p>
          ) : (
            <>
              <Field label="Référent·e : nom et prénom">
                <TextInput name="referentName" defaultValue={team.referent_name ?? ""} required maxLength={100} />
              </Field>
              <Field label="Référent·e : e-mail">
                <TextInput name="referentEmail" type="email" defaultValue={team.referent_email ?? ""} required maxLength={254} />
              </Field>
              <Field label="Référent·e : téléphone">
                <TextInput name="referentPhone" type="tel" defaultValue={team.referent_phone ?? ""} maxLength={30} />
              </Field>
            </>
          )}
          <div className="flex items-end">
            <Button>Enregistrer l&apos;équipe</Button>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="bonus-h">
        <h3 id="bonus-h" className="font-heading text-xl">
          Points de bonus
        </h3>
        <form action={saveBonusPoints} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="teamId" value={team.id} />
          <Field label="Points de bonus (0 à 100)">
            <TextInput name="bonusPoints" type="number" min={0} max={100} step={1} required defaultValue={team.bonus_points} />
          </Field>
          <Button>Enregistrer les points</Button>
        </form>
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="avert-h">
        <h3 id="avert-h" className="font-heading text-xl">
          Avertissements d&apos;éligibilité
        </h3>
        {warnings.length === 0 ? (
          <p role="status" className="text-sm">
            Aucun avertissement en cours.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {warnings.map((w) => {
              const p = players.find((x) => x.id === w.playerId);
              if (!p) return null;
              return (
                <li key={w.playerId} className="flex flex-col gap-2 border-2 border-primary bg-background p-3">
                  <p className="font-semibold">
                    <span aria-hidden="true">⚠ </span>
                    {p.first_name} {p.last_name}
                  </p>
                  <ul className="list-disc pl-5 text-sm">
                    {w.issues.map((i) => (
                      <li key={i}>{ELIGIBILITY_MESSAGES[i]}</li>
                    ))}
                  </ul>
                  <form action={waiveEligibility} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={t.id} />
                    <input type="hidden" name="teamId" value={team.id} />
                    <input type="hidden" name="playerId" value={p.id} />
                    <Field label="Motif (obligatoire)">
                      <TextInput name="reason" required minLength={3} maxLength={300} />
                    </Field>
                    <Button variant="secondary">
                      Lever l&apos;avertissement<span className="sr-only"> : {p.first_name} {p.last_name}</span>
                    </Button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="joueurs-h">
        <h3 id="joueurs-h" className="font-heading text-xl">
          Joueur·ses ({players.length})
        </h3>
        {players.map((p, index) => (
          <form
            key={p.id}
            action={savePlayer}
            className="flex flex-col gap-3 border-2 border-primary bg-background p-3"
            aria-label={`Fiche du/de la joueur·se ${index + 1}`}
          >
            <input type="hidden" name="id" value={t.id} />
            <input type="hidden" name="teamId" value={team.id} />
            <input type="hidden" name="playerId" value={p.id} />
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold">
              <span>Joueur·se {index + 1}</span>
              <PlayerLoyaltyBadges badge={badges.get(p.id)} />
              {warningByPlayer.has(p.id) && <span className="text-sm">(avertissement en cours)</span>}
            </p>
            {p.eligibility_waiver && (
              <p className="rounded border border-text p-2 text-sm">
                <strong>Avertissement levé :</strong> {p.eligibility_waiver}
                <span className="block text-xs text-muted">
                  Modifier la date de naissance annule cette levée.
                </span>
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nom">
                <TextInput name="lastName" defaultValue={p.last_name} required maxLength={100} />
              </Field>
              <Field label="Prénom">
                <TextInput name="firstName" defaultValue={p.first_name} required maxLength={100} />
              </Field>
              <Field label="Date de naissance">
                <TextInput name="birthDate" type="date" defaultValue={p.birth_date} required min="1900-01-01" />
              </Field>
              <Field label="Genre">
                <Select name="gender" defaultValue={p.gender ?? ""}>
                  <option value="">Non précisé</option>
                  <option value="F">Féminin</option>
                  <option value="M">Masculin</option>
                  <option value="X">Autre</option>
                </Select>
              </Field>
              <Field label="Numéro">
                <TextInput name="streetNumber" defaultValue={p.street_number ?? ""} maxLength={20} />
              </Field>
              <Field label="Voie">
                <TextInput name="street" defaultValue={p.street} required maxLength={200} />
              </Field>
              <Field label="Code postal">
                <TextInput name="postalCode" defaultValue={p.postal_code} required pattern="[0-9]{5}" inputMode="numeric" />
              </Field>
              <Field label="Commune">
                <TextInput name="city" defaultValue={p.city} required maxLength={100} />
              </Field>
              <Field label="Affiliation">
                <Select name="affiliation" defaultValue={p.affiliation}>
                  {AFFILIATIONS.map((a) => (
                    <option key={a} value={a}>
                      {AFFILIATION_LABELS[a]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Numéro de licence" hint="Obligatoire pour une licence ; aucun numéro pour TIPO ou Aucune.">
                <TextInput name="licenceNumber" defaultValue={p.licence_number ?? ""} maxLength={50} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="parentalConsent" defaultChecked={p.parental_consent} className="size-5" />
              Autorisation parentale
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="imageConsent" defaultChecked={p.image_consent} className="size-5" />
              Droit à l&apos;image
            </label>
            <Button className="self-start">
              Enregistrer le/la joueur·se {index + 1}
            </Button>
          </form>
        ))}
      </section>
    </>
  );
}

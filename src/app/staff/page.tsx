import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { TournamentFlash } from "@/components/espace/TournamentFlash";
import type { CategoryOption } from "@/components/registration/TeamForm";
import { Button } from "@/components/ui/Button";
import { TextInput } from "@/components/ui/Field";
import type { GenderRule } from "@/domain/tournament/eligibility";
import { publishedScheduleSchema } from "@/lib/schedule/published";
import { createServerSupabase } from "@/lib/supabase/server";
import { TOURNAMENT_COLUMNS, toTournamentRow } from "@/lib/tournaments/access";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { RECEPTION_ROLES, STAFF_ROLE_LABELS, STAFF_ROLES } from "@/lib/tournaments/staff";
import { TEAM_STATUS_LABELS, type TeamStatus } from "@/lib/tournaments/teams";
import {
  addOnsiteTeam,
  checkInTeam,
  forfeitTeam,
  staffSignOut,
} from "./actions";
import { OnsiteTeam, PlanningReminder } from "./OnsiteTeam";
import { StaffSchedule } from "./StaffSchedule";

export const metadata: Metadata = {
  title: "Accès staff",
  robots: { index: false, follow: false },
};

const accessSchema = z.object({
  tournament_id: z.string().uuid(),
  tournament_name: z.string(),
  tournament_slug: z.string(),
  staff_role: z.enum(STAFF_ROLES),
  display_name: z.string(),
  expires_at: z.string(),
});
type Access = z.infer<typeof accessSchema>;

type StaffTeam = {
  id: string;
  number: number | null;
  name: string;
  category_label: string;
  status: TeamStatus;
  player_count: number;
};

const time = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "Europe/Paris",
});

function Expired() {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-md flex-col gap-4 p-4 md:my-8 md:p-6">
      <h1 className="font-heading text-3xl">Accès staff</h1>
      <p
        role="status"
        className="rounded border border-muted bg-surface p-3 text-sm"
      >
        Accès expiré ou révoqué.
      </p>
      <Link href="/" className="text-primary underline">
        Retour à l&apos;accueil
      </Link>
    </main>
  );
}

function Failed() {
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-md flex-col gap-4 p-4 md:my-8 md:p-6">
      <h1 className="font-heading text-3xl">Accès staff</h1>
      <p
        role="alert"
        className="rounded border border-primary bg-surface p-3 text-sm"
      >
        {tournamentErrorMessage("")}
      </p>
    </main>
  );
}

/** Lien vers l'écran de saisie (animateur·rice, table de marque, staff complet). */
function ScoresLink({ tournamentId }: { tournamentId: string }) {
  return (
    <Link
      href={`/staff/saisie?t=${tournamentId}`}
      className="flex min-h-12 items-center justify-center rounded bg-primary px-4 text-lg font-semibold text-on-primary"
    >
      Saisir les résultats
    </Link>
  );
}

/** Lien vers la table de marque (table de marque, staff complet). */
function TableLink({ tournamentId }: { tournamentId: string }) {
  return (
    <Link
      href={`/staff/table?t=${tournamentId}`}
      className="flex min-h-12 items-center justify-center rounded border border-primary px-4 text-lg font-semibold text-primary"
    >
      Table de marque
    </Link>
  );
}

/** Planning publié du tournoi (dernière version en ligne), en lecture seule. */
async function Planning({ tournamentId, open }: { tournamentId: string; open: boolean }) {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc("staff_schedule", {
    p_tournament_id: tournamentId,
  });
  const parsed = data === null ? null : publishedScheduleSchema.safeParse(data);
  return (
    <details open={open} className="rounded border border-muted bg-surface p-3">
      <summary className="cursor-pointer font-semibold">
        Planning{parsed?.success ? ` (version ${parsed.data.version})` : ""}
      </summary>
      <div className="mt-3">
        {error || (parsed && !parsed.success) ? (
          <p role="alert" className="text-sm">
            Le planning n&apos;a pas pu être chargé. Rechargez la page.
          </p>
        ) : !parsed ? (
          <p role="status" className="text-sm">
            Planning pas encore publié.
          </p>
        ) : (
          <StaffSchedule schedule={parsed.data} />
        )}
      </div>
    </details>
  );
}

async function Reception({
  access,
  q,
  showSearch,
  forfeited,
}: {
  access: Access;
  q: string;
  showSearch: boolean;
  /** Forfait enregistré à l'instant sur ce tournoi : rappel de recalculer le planning. */
  forfeited: boolean;
}) {
  const supabase = await createServerSupabase();
  const [{ data: teamRows }, { data: row }, { data: cats }, { data: manages }] = await Promise.all(
    [
      supabase.rpc("staff_team_list", {
        p_tournament_id: access.tournament_id,
      }),
      supabase
        .from("tournaments")
        .select(TOURNAMENT_COLUMNS)
        .eq("id", access.tournament_id)
        .maybeSingle(),
      supabase
        .from("tournament_categories")
        .select("id, label, birth_year_min, birth_year_max, gender_rule")
        .eq("tournament_id", access.tournament_id)
        .order("sort_order"),
      // Chargé du tournoi : le rappel mène à la page Planning.
      supabase.rpc("can_manage_tournament", {
        p_tournament_id: access.tournament_id,
      }),
    ],
  );
  const planningHref =
    manages === true
      ? `/espace/tournois/${access.tournament_id}/planning`
      : undefined;
  const teams = (teamRows ?? []) as StaffTeam[];
  const needle = q.trim().toLowerCase();
  const shown = needle
    ? teams.filter(
        (t) =>
          t.name.toLowerCase().includes(needle) ||
          (t.number !== null &&
            String(t.number) === needle.replace(/^n°\s*/, "")),
      )
    : teams;

  const tournament = row
    ? toTournamentRow(row as Record<string, unknown>)
    : null;
  const categories: CategoryOption[] = (cats ?? []).map((c) => ({
    id: c.id as string,
    label: c.label as string,
    birthYearMin: c.birth_year_min as number | null,
    birthYearMax: c.birth_year_max as number | null,
    genderRule: c.gender_rule as GenderRule,
  }));

  return (
    <>
      {forfeited && <PlanningReminder planningHref={planningHref} />}
      {showSearch && (
        <form
          method="get"
          role="search"
          className="flex flex-wrap items-end gap-2"
        >
          <label className="flex flex-col gap-1 text-sm">
            Rechercher une équipe (nom ou numéro)
            <TextInput name="q" defaultValue={q} />
          </label>
          <Button variant="secondary">Rechercher</Button>
        </form>
      )}

      {shown.length === 0 ? (
        <p
          role="status"
          className="rounded border border-muted bg-surface p-3 text-sm"
        >
          {teams.length === 0
            ? "Aucune équipe inscrite."
            : "Aucune équipe ne correspond."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((tm) => (
            <li
              key={tm.id}
              className="flex flex-col gap-2 rounded border border-muted bg-surface p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold">
                  <span className="font-mono">
                    {tm.number !== null ? `N° ${tm.number}` : "N° —"}
                  </span>{" "}
                  {tm.name}
                </p>
                <span className="rounded border border-primary px-2 py-0.5 text-sm text-primary">
                  {TEAM_STATUS_LABELS[tm.status] ?? tm.status}
                </span>
              </div>
              <p className="text-sm text-muted">
                {tm.category_label} · {tm.player_count} joueur·se
                {tm.player_count > 1 ? "s" : ""}
              </p>
              <div className="flex flex-wrap gap-2">
                {(tm.status === "pending" || tm.status === "confirmed") && (
                  <form action={checkInTeam}>
                    <input type="hidden" name="teamId" value={tm.id} />
                    <Button>Présente : {tm.name}</Button>
                  </form>
                )}
                {tm.status !== "forfeit" && tm.status !== "rejected" && (
                  <form action={forfeitTeam}>
                    <input type="hidden" name="teamId" value={tm.id} />
                    <input
                      type="hidden"
                      name="tournamentId"
                      value={access.tournament_id}
                    />
                    <Button variant="danger">Forfait : {tm.name}</Button>
                  </form>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <details className="rounded border border-muted bg-surface p-3">
        <summary className="cursor-pointer font-semibold">
          Inscrire une équipe sur place
        </summary>
        <div className="mt-3">
          {!tournament ||
          !tournament.settingsValid ||
          categories.length === 0 ? (
            <p role="status" className="text-sm">
              Les inscriptions sur place ne sont pas disponibles : réglages ou
              catégories manquants.
            </p>
          ) : (
            <OnsiteTeam
              slug={tournament.slug}
              startsOn={tournament.starts_on}
              categories={categories}
              rules={tournament.settings.registration}
              submitAction={addOnsiteTeam.bind(null, tournament.id)}
              planningHref={planningHref}
            />
          )}
        </div>
      </details>
    </>
  );
}

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string; ok?: string; q?: string; t?: string }>;
}) {
  const { erreur, ok, q, t } = await searchParams;
  const supabase = await createServerSupabase();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user?.is_anonymous) return <Expired />;

  const { data, error } = await supabase.rpc("staff_context");
  if (
    error ||
    (data !== null && !z.array(accessSchema).safeParse(data).success)
  )
    return <Failed />;
  if (data === null) return <Expired />;
  // Un seul panneau par tournoi et rôle (plusieurs jetons peuvent ouvrir le même accès).
  const seen = new Set<string>();
  const accesses = (data as Access[]).filter((a) => {
    const key = `${a.tournament_id}:${a.staff_role}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (accesses.length === 0) return <Expired />;
  const receives = (a: Access) => RECEPTION_ROLES.includes(a.staff_role);
  const firstReception = accesses.find(receives);
  // Accueil + staff complet sur le même tournoi : un seul panneau d'accueil.
  const receptionShown = new Set<string>();
  const showsReception = (a: Access) => {
    if (!receives(a) || receptionShown.has(a.tournament_id)) return false;
    receptionShown.add(a.tournament_id);
    return true;
  };
  // Un seul lien de saisie par tournoi (l'écran réunit les droits de tous les rôles).
  const scoresShown = new Set<string>();
  const showsScores = (a: Access) => {
    if (scoresShown.has(a.tournament_id)) return false;
    scoresShown.add(a.tournament_id);
    return true;
  };
  // Un seul lien de table de marque par tournoi (scorekeeper ou staff complet).
  const tableShown = new Set<string>();
  const showsTable = (a: Access) => {
    if ((a.staff_role !== "scorekeeper" && a.staff_role !== "full") || tableShown.has(a.tournament_id)) return false;
    tableShown.add(a.tournament_id);
    return true;
  };
  // Un seul planning par tournoi, quel que soit le nombre de rôles.
  const planningShown = new Set<string>();
  const showsPlanning = (a: Access) => {
    if (planningShown.has(a.tournament_id)) return false;
    planningShown.add(a.tournament_id);
    return true;
  };
  return (
    <main className="panel mx-auto my-4 flex w-[calc(100%-1.5rem)] max-w-3xl flex-col gap-6 p-4 md:my-8 md:p-6">
      <h1 className="font-heading text-3xl">Accès staff</h1>
      <TournamentFlash erreur={erreur} ok={ok} />
      {accesses.map((a) => (
        <section
          key={`${a.tournament_id}-${a.staff_role}`}
          className="flex flex-col gap-3"
        >
          <header>
            <h2 className="font-heading text-xl">{a.tournament_name}</h2>
            <p className="text-sm text-muted">
              {a.display_name} · {STAFF_ROLE_LABELS[a.staff_role]}{" "}
              · accès jusqu&apos;au {time.format(new Date(a.expires_at))}
            </p>
          </header>
          {showsReception(a) && (
            <Reception
              access={a}
              q={a === firstReception ? (q ?? "") : ""}
              showSearch={a === firstReception}
              forfeited={ok === "forfait" && t === a.tournament_id}
            />
          )}
          {a.staff_role !== "reception" && showsScores(a) && (
            <ScoresLink tournamentId={a.tournament_id} />
          )}
          {showsTable(a) && <TableLink tournamentId={a.tournament_id} />}
          {showsPlanning(a) && (
            <Planning tournamentId={a.tournament_id} open={a.staff_role !== "reception"} />
          )}
        </section>
      ))}
      <form action={staffSignOut}>
        <Button variant="secondary">Se déconnecter</Button>
      </form>
    </main>
  );
}

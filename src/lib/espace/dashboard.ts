/**
 * « Mon espace » du chargé (module 7, spec § 6.10) : faits par tournoi (préparation, inscriptions en
 * attente, planning, qualification nationale), liste « À faire maintenant » et chiffres de la saison.
 * Comptes lus avec la liste des tournois (agrégats embarqués), plannings publiés par lot
 * d'identifiants ; seule la qualification nationale des tournois terminés est lue tournoi par tournoi.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TournamentStatus } from "@/domain/tournament/status";
import { isArchitect, type SessionUser } from "@/lib/auth/session-model";
import { pickSeason, scopeCommitteeIds, sortCommittees } from "@/lib/season/access";
import { seasonStatsSchema } from "@/lib/season/schemas";
import { managedCommitteeIds, TOURNAMENT_COLUMNS, toTournamentRow, type TournamentRow } from "@/lib/tournaments/access";
import { prepSteps, type PrepStep } from "@/lib/tournaments/preparation";

export type TournamentFacts = {
  id: string;
  name: string;
  status: TournamentStatus;
  pendingTeams: number;
  scheduleDone: boolean;
  qualificationPending: boolean;
};

export type TodoItem = {
  kind: "pending_registrations" | "publish_schedule" | "confirm_qualification";
  tournamentId: string;
  tournamentName: string;
  count?: number;
  href: string;
};

/** Tâches « À faire maintenant », dans l'ordre des tournois (fonction pure). */
export function buildTodos(facts: TournamentFacts[]): TodoItem[] {
  const todos: TodoItem[] = [];
  for (const f of facts) {
    const base = { tournamentId: f.id, tournamentName: f.name };
    const tab = `/espace/tournois/${f.id}`;
    if (f.pendingTeams > 0)
      todos.push({ kind: "pending_registrations", ...base, count: f.pendingTeams, href: `${tab}/equipes?statut=pending` });
    if ((f.status === "registration_open" || f.status === "registration_closed") && !f.scheduleDone)
      todos.push({ kind: "publish_schedule", ...base, href: `${tab}/planning` });
    if (f.qualificationPending) todos.push({ kind: "confirm_qualification", ...base, href: `${tab}/resultats` });
  }
  return todos;
}

/** Filtre « Mes tournois » (paramètre d'URL `?vue=`). */
export type DashboardView = "a-venir" | "termines" | "archives";
export const DASHBOARD_VIEWS: { value: DashboardView; label: string }[] = [
  { value: "a-venir", label: "À venir" },
  { value: "termines", label: "Terminés" },
  { value: "archives", label: "Archivés" },
];

export function parseView(value: string | undefined): DashboardView {
  return value === "termines" || value === "archives" ? value : "a-venir";
}

/** À venir : brouillon, inscriptions, en cours ; Terminés ; Archivés. */
export function inView(status: TournamentStatus, view: DashboardView): boolean {
  if (view === "archives") return status === "archived";
  if (view === "termines") return status === "finished";
  return status !== "finished" && status !== "archived";
}

/** Comptes par tournoi lus avec la liste (agrégats embarqués : aucune limite de 1 000 lignes). */
export type ManagedCounts = { categories: number; workshops: number; pendingTeams: number };
export type ManagedTournament = { tournament: TournamentRow; teams: number; counts: ManagedCounts };

type CountEmbed = { count: number }[] | null | undefined;
type ManagedRaw = Record<string, unknown> & {
  teams?: CountEmbed;
  categories?: CountEmbed;
  pending?: CountEmbed;
  workshops?: { id: string }[] | null;
};

const embedCount = (embed: CountEmbed) => embed?.[0]?.count ?? 0;

/**
 * Tournois gérés : tous pour l'architecte, sinon ceux des comités du chargé (la RLS laisse lire
 * les tournois publiés : restriction explicite). Erreur de lecture levée (jamais « Aucun tournoi »).
 * Catégories, équipes et équipes en attente sont comptées par la base dans la même lecture ; les
 * ateliers sont embarqués par identifiant (lecture de `workshops` accordée colonne par colonne :
 * l'agrégat `count` y est refusé), comptés ici.
 */
export async function loadManagedTournaments(supabase: SupabaseClient, user: SessionUser): Promise<ManagedTournament[]> {
  const committeeIds = managedCommitteeIds(user);
  if (!isArchitect(user) && committeeIds.length === 0) return [];
  let query = supabase
    .from("tournaments")
    // Relation nommée : story_results relie aussi tournaments et teams (embarquement ambigu sinon).
    .select(
      `${TOURNAMENT_COLUMNS}, teams!teams_tournament_id_fkey(count), pending:teams!teams_tournament_id_fkey(count), categories:tournament_categories(count), workshops(id)`,
    )
    .eq("pending.status", "pending")
    .order("starts_on", { ascending: false });
  if (!isArchitect(user)) query = query.in("committee_id", committeeIds);
  const { data, error } = await query;
  if (error) throw new Error(`Lecture des tournois impossible : ${error.code ?? ""} ${error.message}`);
  return ((data ?? []) as unknown as ManagedRaw[]).map(({ teams, pending, categories, workshops, ...raw }) => ({
    tournament: toTournamentRow(raw),
    teams: embedCount(teams),
    counts: { categories: embedCount(categories), workshops: workshops?.length ?? 0, pendingTeams: embedCount(pending) },
  }));
}

export type TournamentProgress = { steps: PrepStep[]; facts: TournamentFacts };

/**
 * Préparation et faits de chaque tournoi non archivé, à partir des comptes de la liste : une lecture
 * groupée des plannings publiés (au plus une ligne par tournoi) et la qualification nationale (même
 * source que l'archivage suspendu : `archive_suspended`) des seuls tournois terminés. Lecture en
 * erreur : journalisée, planning compté non publié et qualification non signalée.
 */
export async function loadProgress(
  supabase: SupabaseClient,
  managed: ManagedTournament[],
): Promise<Map<string, TournamentProgress>> {
  const live = managed.filter((m) => m.tournament.status !== "archived");
  const result = new Map<string, TournamentProgress>();
  if (live.length === 0) return result;
  const ids = live.map((m) => m.tournament.id);
  const finished = live.filter((m) => m.tournament.status === "finished").map((m) => m.tournament.id);
  const [schedulesRes, suspended] = await Promise.all([
    supabase.from("schedules").select("tournament_id").in("tournament_id", ids).not("published_snapshot", "is", null),
    Promise.all(
      finished.map(async (id) => {
        const { data, error } = await supabase.rpc("archive_suspended", { p_tournament_id: id });
        if (error) console.error("archive_suspended", error.message);
        return [id, data === true] as const;
      }),
    ),
  ]);
  if (schedulesRes.error) console.error("schedules", schedulesRes.error.message);
  const published = new Set(((schedulesRes.data ?? []) as { tournament_id: string }[]).map((r) => r.tournament_id));
  const pendingQualification = new Map(suspended);
  for (const { tournament: t, counts } of live) {
    const scheduleDone = published.has(t.id);
    result.set(t.id, {
      steps: prepSteps(t, { categories: counts.categories, workshops: counts.workshops, scheduleDone }),
      facts: {
        id: t.id,
        name: t.name,
        status: t.status,
        pendingTeams: counts.pendingTeams,
        scheduleDone,
        qualificationPending: pendingQualification.get(t.id) ?? false,
      },
    });
  }
  return result;
}

/** Chiffres de la saison pour Mon espace ; une valeur null s'affiche « — » (lecture en échec). */
export type SeasonSummary = {
  label: string;
  tournaments: number | null;
  teams: number | null;
  participants: number | null;
  /** Parts de 0 à 1, null sans dénominateur ou en échec. */
  girls: number | null;
  qpv: number | null;
  returning: number | null;
};

export type SeasonContext = {
  /** « Chargé·e de tournoi · UFOLEP 54 », « Architecte »… */
  roleLabel: string;
  season: SeasonSummary | null;
};

const ratio = (part: number, total: number) => (total > 0 ? part / total : null);

function roleLabel(user: SessionUser, codes: Map<string, string>): string {
  if (isArchitect(user)) return "Architecte";
  const labelFor = (role: "tournament_manager" | "committee_manager", title: string) => {
    const ids = [...new Set(user.roles.filter((r) => r.role === role && r.committeeId).map((r) => r.committeeId as string))];
    if (ids.length === 0) return null;
    const committees = ids.map((id) => codes.get(id)).filter((c): c is string => !!c);
    return committees.length > 0 ? `${title} · UFOLEP ${committees.join(", ")}` : title;
  };
  return (
    labelFor("tournament_manager", "Chargé·e de tournoi") ??
    labelFor("committee_manager", "Responsable de comité") ??
    (user.roles.some((r) => r.role === "staff") ? "Staff" : "Organisateur·rice")
  );
}

/**
 * Étiquette de rôle et chiffres de la saison courante, au périmètre par défaut de la page Saison
 * (architecte : national ; sinon le premier de ses comités par code) : `season_stats` lu côté serveur.
 * `withStats` faux (pas d'accès à la saison) : étiquette seule.
 */
export async function loadSeasonContext(
  supabase: SupabaseClient,
  user: SessionUser,
  withStats: boolean,
): Promise<SeasonContext> {
  const architect = isArchitect(user);
  const ownIds = scopeCommitteeIds(user);
  const [seasonsRes, committeesRes] = await Promise.all([
    withStats
      ? supabase.from("seasons").select("id, label, is_current").order("starts_on", { ascending: false })
      : null,
    ownIds.length > 0 ? supabase.from("committees").select("id, code").in("id", ownIds) : null,
  ]);
  if (seasonsRes?.error) console.error("seasons", seasonsRes.error.message);
  if (committeesRes?.error) console.error("committees", committeesRes.error.message);
  const committees = sortCommittees((committeesRes?.data ?? []) as { id: string; code: string }[]);
  const label = roleLabel(user, new Map(committees.map((c) => [c.id, c.code])));
  if (!withStats) return { roleLabel: label, season: null };

  const season = pickSeason((seasonsRes?.data ?? []) as { id: string; label: string; is_current: boolean }[]);
  const committeeId = architect ? null : (committees[0]?.id ?? null);
  if (!season || (!architect && committeeId === null)) return { roleLabel: label, season: null };

  const empty: SeasonSummary = {
    label: season.label,
    tournaments: null,
    teams: null,
    participants: null,
    girls: null,
    qpv: null,
    returning: null,
  };
  try {
    const { data, error } = await supabase.rpc("season_stats", { p_season_id: season.id, p_committee_id: committeeId });
    if (error) {
      console.error("season_stats", error.message);
      return { roleLabel: label, season: empty };
    }
    const parsed = seasonStatsSchema.safeParse(data);
    if (!parsed.success) {
      console.error("season_stats : forme invalide", parsed.error.message);
      return { roleLabel: label, season: empty };
    }
    const s = parsed.data;
    const participants = s.participation.players.participants;
    return {
      roleLabel: label,
      season: {
        label: season.label,
        tournaments: s.tournaments.total,
        // Par tournoi : inscrites (à venir, en cours) ou ayant pris part (terminé, archivé).
        teams: s.rows.reduce((sum, r) => sum + r.teams, 0),
        participants,
        girls: ratio(s.participation.girls, participants),
        qpv: ratio(s.participation.qpv, participants),
        returning: ratio(s.loyalty.returningPersons, s.loyalty.distinctPersons),
      },
    };
  } catch (error) {
    console.error("season_stats", error);
    return { roleLabel: label, season: empty };
  }
}

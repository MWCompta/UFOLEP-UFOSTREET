import "server-only";
import { groupOf, groupOfUnit, type PlayGroup } from "@/domain/schedule/groups";
import { toParisIso } from "@/domain/schedule/timeline";
import type {
  BreakKind,
  PlannedMatch,
  RuptureFormat,
  Scenario,
  ScheduleBreak,
  ScheduleDay,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";
import type { Absence, LaunchedSlot } from "@/domain/schedule/rest";
import type { AdvanceForfeit, RestData } from "@/lib/schedule/rest-plan";
import { isoToParisLocal } from "@/lib/tournaments/paris-time";
import { fetchAllPages } from "@/lib/supabase/paging";
import { createServerSupabase } from "@/lib/supabase/server";
import { requireTournamentManager } from "@/lib/tournaments/access";

// ---------------------------------------------------------------------------
// Mise en forme pure des lignes de la base (testée dans schedule-load.test.ts)
// ---------------------------------------------------------------------------

type TeamRow = {
  id: string;
  number: number | null;
  name: string;
  category_id: string;
  status: string;
};

/** Équipes du planning ; `groups` : groupes fusionnés (une catégorie absente forme un groupe seul). */
export function toTeamRefs<T extends TeamRow>(rows: T[], groups: PlayGroup[] = []): TeamRef[] {
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    name: r.name,
    categoryId: r.category_id,
    groupId: groupOf(groups, r.category_id),
    status: r.status,
  }));
}

type CategoryRow = { id: string; label: string; play_group_id: string };
type PlayGroupRow = { id: string; finals_merged: boolean };

/**
 * Groupes fusionnés (au moins deux catégories), catégories dans l'ordre reçu
 * (`sort_order`) ; une catégorie seule forme son groupe implicite (même identifiant).
 */
export function toPlayGroups(categories: CategoryRow[], groups: PlayGroupRow[]): PlayGroup[] {
  return groups
    .map((g) => ({
      id: g.id,
      categoryIds: categories.filter((c) => c.play_group_id === g.id).map((c) => c.id),
      finalsMerged: g.finals_merged,
    }))
    .filter((g) => g.categoryIds.length > 1)
    .sort((a, b) => categories.findIndex((c) => c.id === a.categoryIds[0]) - categories.findIndex((c) => c.id === b.categoryIds[0]));
}

type ActivityEmbed = { family_id: string; rupture_format: string | null };

type WorkshopRow = {
  id: string;
  label: string;
  location_label: string;
  rule: unknown;
  duration_minutes: number;
  in_rotation: boolean;
  /** Relation embarquée (objet, ou tableau selon le client). */
  activities: ActivityEmbed | ActivityEmbed[] | null;
};

const RUPTURE_FORMATS: RuptureFormat[] = ["together", "duels", "passages", "free"];

export function toWorkshopRefs(rows: WorkshopRow[]): WorkshopRef[] {
  return rows.map((r) => {
    const activity = Array.isArray(r.activities) ? (r.activities[0] ?? null) : r.activities;
    const ruleType =
      r.rule && typeof r.rule === "object" && typeof (r.rule as { type?: unknown }).type === "string"
        ? (r.rule as { type: string }).type
        : // Règle illisible : traitée comme un duel (jamais de rencontre à trois).
          "versus";
    const format = activity?.rupture_format as RuptureFormat | null | undefined;
    return {
      id: r.id,
      label: r.label,
      locationLabel: r.location_label,
      ruleType,
      durationMinutes: r.duration_minutes,
      inRotation: r.in_rotation,
      isRupture: activity?.family_id === "rupture",
      ruptureFormat: format && RUPTURE_FORMATS.includes(format) ? format : "together",
    };
  });
}

/** Instant (timestamptz) → ISO à l'heure murale de Paris avec son décalage. */
export function toParisOffsetIso(iso: string): string {
  const local = isoToParisLocal(iso); // « AAAA-MM-JJTHH:MM »
  const [h, m] = local.slice(11, 16).split(":").map(Number);
  return toParisIso(local.slice(0, 10), h * 60 + m);
}

const hhmm = (time: string) => time.slice(0, 5);

type ScheduleRow = {
  settings: unknown;
  scenario: string;
  round_minutes: number;
  odd_team_mode: string;
  seed: number | string;
};

type DayRow = {
  day_index: number;
  date: string;
  start_time: string;
  target_end_time: string | null;
  round_count: number;
  category_ids: string[] | null;
};

type BreakRow = {
  id: string;
  day_index: number;
  after_round: number;
  kind: string;
  label: string;
  minutes: number;
  sort_order: number;
  workshop_id: string | null;
  rupture_format: string | null;
};

type MatchRow = {
  id: string;
  phase: string;
  round: number | null;
  break_id: string | null;
  workshop_id: string;
  /** Rempli pour un groupe d'une seule catégorie (même identifiant que le groupe). */
  category_id: string | null;
  /** Groupe de rencontre ; à défaut (lignes antérieures aux groupes), la catégorie. */
  play_group_id?: string | null;
  result_locked?: boolean;
  match_teams: {
    team_id: string;
    position: number;
    planned_at: string | null;
    /**
     * Forfait déclaré d'avance pour cette équipe (relation embarquée). Même clé
     * que match_teams : PostgREST renvoie un objet (ou null), pas un tableau.
     */
    match_forfeits?: { team_id: string } | { team_id: string }[] | null;
  }[];
};

const SCENARIOS: Scenario[] = [
  "single_day",
  "split_two_days",
  "rotation_then_finals",
  "category_per_day",
  "full_each_day",
];

function settingsOf(row: ScheduleRow): ScheduleDraft["settings"] {
  const s = (row.settings && typeof row.settings === "object" ? row.settings : {}) as Record<string, unknown>;
  const scenario = SCENARIOS.includes(s.scenario as Scenario) ? (s.scenario as Scenario) : (row.scenario as Scenario);
  const odd = s.oddTeamMode === "bye" || s.oddTeamMode === "trio" ? s.oddTeamMode : row.odd_team_mode;
  const seed = typeof s.seed === "number" && Number.isFinite(s.seed) ? s.seed : Number(row.seed);
  return { scenario, oddTeamMode: odd as "bye" | "trio", seed };
}

/** Blocs dans l'ordre du brouillon (breakIndex) : jour, tour, ordre d'affichage, identifiant. */
function orderBreaks<T extends Pick<BreakRow, "id" | "day_index" | "after_round" | "sort_order">>(breaks: T[]): T[] {
  return [...breaks].sort(
    (a, b) =>
      a.day_index - b.day_index ||
      a.after_round - b.after_round ||
      a.sort_order - b.sort_order ||
      a.id.localeCompare(b.id),
  );
}

const SLOT_KINDS = new Set(["round", "break", "final"]);

/** Créneaux lancés lisibles de `live_state.launched` (les autres sont ignorés). */
function launchedSlots(value: unknown): LaunchedSlot[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v): LaunchedSlot[] => {
    if (!v || typeof v !== "object") return [];
    const s = v as Record<string, unknown>;
    if (typeof s.dayIndex !== "number" || typeof s.kind !== "string" || !SLOT_KINDS.has(s.kind)) return [];
    return [
      {
        dayIndex: s.dayIndex,
        kind: s.kind as LaunchedSlot["kind"],
        round: typeof s.round === "number" ? s.round : null,
        breakIndex: typeof s.breakIndex === "number" ? s.breakIndex : null,
      },
    ];
  });
}

/** Absences lisibles de `teams.schedule_absences` ([début, fin ou null], entiers ; les autres sont ignorées). */
function absenceList(value: unknown): Absence[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((a): Absence[] =>
    Array.isArray(a) && a.length === 2 && Number.isInteger(a[0]) && (a[1] === null || Number.isInteger(a[1]))
      ? [[a[0] as number, a[1] as number | null]]
      : [],
  );
}

/**
 * État figé et liste précédente pour le recalcul de la suite du planning :
 * créneaux lancés, tours et blocs avec un résultat, ateliers fermés,
 * groupes qualifiés, premiers tours des équipes ajoutées, absences des
 * équipes parties, équipes de l'instantané publié et forfaits déclarés d'avance.
 */
export function toRestData(input: {
  breaks: BreakRow[];
  matches: MatchRow[];
  launched: unknown;
  workshops: { id: string; closed_at?: string | null }[];
  /** Unités qualifiées (`final_brackets.category_id`) et groupes fusionnés : groupes qualifiés. */
  qualifiedUnitIds: string[];
  groups: PlayGroup[];
  teams: { id: string; schedule_from_round?: number | null; schedule_absences?: unknown }[];
  snapshotTeams: unknown;
}): RestData {
  const breakIndex = new Map(orderBreaks(input.breaks).map((b, i) => [b.id, i]));
  const lockedRounds = new Set<number>();
  const lockedBreakIndexes = new Set<number>();
  const advanceForfeits: AdvanceForfeit[] = [];
  for (const m of input.matches) {
    const rotation = m.phase === "rotation";
    const index = m.break_id !== null ? breakIndex.get(m.break_id) : undefined;
    if (m.result_locked) {
      if (rotation && m.round !== null) lockedRounds.add(m.round);
      else if (!rotation && index !== undefined) lockedBreakIndexes.add(index);
    }
    for (const t of m.match_teams)
      for (const f of [t.match_forfeits ?? []].flat())
        advanceForfeits.push({
          teamId: f.team_id,
          phase: rotation ? "rotation" : "rupture",
          round: rotation ? m.round : null,
          breakIndex: rotation ? null : (index ?? null),
        });
  }
  const snapshotTeams = Array.isArray(input.snapshotTeams) ? input.snapshotTeams : [];
  return {
    launched: launchedSlots(input.launched),
    lockedRounds: [...lockedRounds].sort((a, b) => a - b),
    lockedBreakIndexes: [...lockedBreakIndexes].sort((a, b) => a - b),
    closedWorkshopIds: input.workshops.filter((w) => w.closed_at).map((w) => w.id),
    qualifiedGroupIds: [...new Set(input.qualifiedUnitIds.map((u) => groupOfUnit(input.groups, u)))],
    fromRounds: Object.fromEntries(
      input.teams.flatMap((t) =>
        typeof t.schedule_from_round === "number" ? [[t.id, t.schedule_from_round] as const] : [],
      ),
    ),
    absences: Object.fromEntries(
      input.teams.flatMap((t) => {
        const list = absenceList(t.schedule_absences);
        return list.length > 0 ? [[t.id, list] as const] : [];
      }),
    ),
    publishedTeamIds: snapshotTeams.flatMap((t) =>
      t && typeof t === "object" && typeof (t as { teamId?: unknown }).teamId === "string"
        ? [(t as { teamId: string }).teamId]
        : [],
    ),
    advanceForfeits,
  };
}

/** Brouillon enregistré (null sans planning). Blocs ordonnés par jour, tour puis ordre d'affichage. */
export function toScheduleDraft(input: {
  schedule: ScheduleRow | null;
  days: DayRow[];
  breaks: BreakRow[];
  matches: MatchRow[];
}): ScheduleDraft | null {
  if (!input.schedule) return null;

  const days: ScheduleDay[] = [...input.days]
    .sort((a, b) => a.day_index - b.day_index)
    .map((d) => ({
      dayIndex: d.day_index,
      date: d.date,
      startTime: hhmm(d.start_time),
      targetEndTime: d.target_end_time ? hhmm(d.target_end_time) : null,
      roundCount: d.round_count,
      categoryIds: d.category_ids,
    }));

  const orderedBreaks = orderBreaks(input.breaks);
  const breakIndex = new Map(orderedBreaks.map((b, i) => [b.id, i]));
  const breaks: ScheduleBreak[] = orderedBreaks.map((b) => ({
    dayIndex: b.day_index,
    afterRound: b.after_round,
    kind: b.kind as BreakKind,
    label: b.label,
    minutes: b.minutes,
    sortOrder: b.sort_order,
    ...(b.workshop_id ? { workshopId: b.workshop_id } : {}),
    ...(b.rupture_format ? { ruptureFormat: b.rupture_format as RuptureFormat } : {}),
  }));

  const matches: PlannedMatch[] = input.matches
    .map((m) => {
      const groupId = (m.play_group_id ?? m.category_id)!;
      const teams = [...m.match_teams]
        .sort((a, b) => a.position - b.position)
        .map((t) => ({
          teamId: t.team_id,
          position: t.position,
          ...(t.planned_at ? { plannedAt: toParisOffsetIso(t.planned_at) } : {}),
        }));
      if (m.phase === "rotation") {
        return { phase: "rotation" as const, round: m.round ?? 0, workshopId: m.workshop_id, groupId, teams };
      }
      return {
        phase: "rupture" as const,
        breakIndex: breakIndex.get(m.break_id ?? "") ?? -1,
        workshopId: m.workshop_id,
        groupId,
        teams,
      };
    })
    .sort((a, b) => {
      if (a.phase !== b.phase) return a.phase === "rotation" ? -1 : 1;
      if (a.phase === "rotation") return (a.round ?? 0) - (b.round ?? 0);
      return (a.breakIndex ?? 0) - (b.breakIndex ?? 0);
    });

  return {
    settings: settingsOf(input.schedule),
    roundMinutes: input.schedule.round_minutes,
    days,
    breaks,
    matches,
  };
}

export type ScheduleState = {
  revision: number;
  publishedVersion: number;
  /** Date de la version publiée en ligne (null si rien n'est publié). */
  publishedAt: string | null;
  /** Révision enregistrée qui a été publiée (null si rien n'est publié). */
  publishedRevision: number | null;
  status: "draft" | "published" | "none";
};

export function scheduleState(
  row: {
    revision: number;
    status: string;
    published_version: number;
    published_at: string | null;
    published_revision: number;
  } | null,
  isPublished: boolean,
): ScheduleState {
  if (!row) return { revision: 0, publishedVersion: 0, publishedAt: null, publishedRevision: null, status: "none" };
  return {
    revision: row.revision,
    publishedVersion: row.published_version,
    publishedAt: isPublished ? row.published_at : null,
    publishedRevision: isPublished ? row.published_revision : null,
    status: row.status === "published" ? "published" : "draft",
  };
}

// ---------------------------------------------------------------------------
// Chargement (serveur, chargé du tournoi : la RLS fait foi)
// ---------------------------------------------------------------------------

export type ScheduleTournament = {
  id: string;
  name: string;
  slug: string;
  status: string;
  startsOn: string;
  endsOn: string;
  ruptures: number;
  storyChallenge: boolean;
};

export type ScheduleContext = ScheduleState & {
  tournament: ScheduleTournament;
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  /** Groupes de rencontre fusionnés (une catégorie absente forme un groupe seul). */
  groups: PlayGroup[];
  draft: ScheduleDraft | null;
  /** État figé et liste précédente (recalcul de la suite du planning). */
  rest: RestData;
};

/**
 * Données de l'onglet Planning, réservées au chargé du tournoi (404 sinon ; la
 * RLS fait aussi foi sur les tables du planning). Aucune donnée de joueur·se.
 */
export async function loadScheduleContext(tournamentId: string): Promise<ScheduleContext> {
  const { tournament } = await requireTournamentManager(tournamentId);
  const id = tournament.id;
  const supabase = await createServerSupabase();
  const results = await Promise.all([
    // Équipes, blocs et rencontres peuvent dépasser max_rows (1000) : lecture paginée.
    fetchAllPages((from, to) =>
      supabase
        .from("teams")
        .select("id, number, name, category_id, status, schedule_from_round, schedule_absences")
        .eq("tournament_id", id)
        .order("number", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("workshops")
      .select(
        "id, label, location_label, rule, duration_minutes, in_rotation, closed_at, activities(family_id, rupture_format)",
      )
      .eq("tournament_id", id)
      .order("sort_order")
      .order("id"),
    supabase
      .from("tournament_categories")
      .select("id, label, play_group_id")
      .eq("tournament_id", id)
      .order("sort_order")
      .order("id"),
    supabase.from("play_groups").select("id, finals_merged").eq("tournament_id", id),
    supabase
      .from("schedules")
      .select("settings, scenario, round_minutes, odd_team_mode, seed, revision, status, published_version, published_at, published_revision")
      .eq("tournament_id", id)
      .maybeSingle(),
    // L'instantané peut être volumineux : on ne fait que tester sa présence.
    supabase
      .from("schedules")
      .select("tournament_id", { count: "exact", head: true })
      .eq("tournament_id", id)
      .not("published_snapshot", "is", null),
    supabase
      .from("schedule_days")
      .select("day_index, date, start_time, target_end_time, round_count, category_ids")
      .eq("tournament_id", id),
    fetchAllPages((from, to) =>
      supabase
        .from("schedule_breaks")
        .select("id, day_index, after_round, kind, label, minutes, sort_order, workshop_id, rupture_format")
        .eq("tournament_id", id)
        .order("id")
        .range(from, to),
    ),
    // Jusqu'à 3000 rencontres (save_schedule) ; chacune embarque ses 1 à 64 équipes.
    fetchAllPages((from, to) =>
      supabase
        .from("matches")
        .select(
          "id, phase, round, break_id, workshop_id, category_id, play_group_id, result_locked, match_teams(team_id, position, planned_at, match_forfeits(team_id))",
        )
        .eq("tournament_id", id)
        .order("id")
        .range(from, to),
    ),
    // Créneaux lancés au chrono (même arrêtés depuis) : tours figés.
    supabase.from("live_state").select("launched").eq("tournament_id", id).maybeSingle(),
    supabase.from("final_brackets").select("category_id").eq("tournament_id", id),
    // Liste des équipes de la version publiée seulement, pas tout l'instantané.
    supabase
      .from("schedules")
      .select("teams:published_snapshot->teams")
      .eq("tournament_id", id)
      .not("published_snapshot", "is", null)
      .maybeSingle(),
  ]);
  const [teams, workshops, categories, playGroups, schedule, published, days, breaks, matches, live, finals, snapshotTeams] =
    results;
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(`SCHEDULE_LOAD_FAILED: ${failed.error.message}`);

  const scheduleRow = schedule.data as (ScheduleRow & Parameters<typeof scheduleState>[0]) | null;
  const categoryRows = (categories.data ?? []) as CategoryRow[];
  const groups = toPlayGroups(categoryRows, (playGroups.data ?? []) as PlayGroupRow[]);
  return {
    tournament: {
      id,
      name: tournament.name,
      slug: tournament.slug,
      status: tournament.status,
      startsOn: tournament.starts_on,
      endsOn: tournament.ends_on,
      ruptures: tournament.settings.ruptures,
      storyChallenge: tournament.settings.storyChallenge,
    },
    teams: toTeamRefs((teams.data ?? []) as TeamRow[], groups),
    workshops: toWorkshopRefs((workshops.data ?? []) as WorkshopRow[]),
    categories: categoryRows.map((c) => ({ id: c.id, label: c.label })),
    groups,
    draft: toScheduleDraft({
      schedule: scheduleRow,
      days: (days.data ?? []) as DayRow[],
      breaks: (breaks.data ?? []) as BreakRow[],
      matches: (matches.data ?? []) as MatchRow[],
    }),
    rest: toRestData({
      breaks: (breaks.data ?? []) as BreakRow[],
      matches: (matches.data ?? []) as MatchRow[],
      launched: (live.data as { launched?: unknown } | null)?.launched,
      workshops: (workshops.data ?? []) as { id: string; closed_at?: string | null }[],
      qualifiedUnitIds: ((finals.data ?? []) as { category_id: string }[]).map((f) => f.category_id),
      groups,
      teams: (teams.data ?? []) as { id: string; schedule_from_round?: number | null; schedule_absences?: unknown }[],
      snapshotTeams: (snapshotTeams.data as { teams?: unknown } | null)?.teams,
    }),
    ...scheduleState(scheduleRow, (published.count ?? 0) > 0),
  };
}

import { findGroup, groupLabel, groupOf, type PlayGroup } from "./groups";
import { computeTimeline, type TimelineEntry } from "./timeline";
import type {
  BreakKind,
  RuptureFormat,
  Scenario,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "./types";

/**
 * Clés de premier niveau acceptées par publish_schedule (migration
 * 20261205000900) : toute autre clé fait refuser la publication.
 */
export const SNAPSHOT_KEYS = [
  "version",
  "generatedAt",
  "tournament",
  "days",
  "timeline",
  "matches",
  "teams",
  "workshops",
  "categories",
  "breaks",
  "rounds",
  "rupturesBlocks",
  "settings",
] as const;

export type SnapshotContext = {
  tournament: {
    id: string;
    name: string;
    slug: string;
    startsOn: string;
    endsOn: string;
  };
  /**
   * `fromRound` : premier tour d'une équipe ajoutée en cours de tournoi ;
   * `absentRounds` : tours où une équipe partie puis revenue n'a pas joué.
   */
  teams: (TeamRef & { fromRound?: number; absentRounds?: [number, number | null][] })[];
  workshops: WorkshopRef[];
  /** Dans l'ordre d'affichage (`sortOrder` à défaut) : il fixe le nom des groupes. */
  categories: { id: string; label: string; sortOrder?: number }[];
  /** Groupes de rencontre fusionnés (une catégorie absente forme un groupe seul). */
  groups: PlayGroup[];
  /** ISO ; fourni par l'appelant pour garder la fonction pure. */
  generatedAt: string;
};

export type SnapshotTeam = {
  teamId: string;
  number: number | null;
  name: string;
  categoryId: string;
  /** Équipe ajoutée par un recalcul : aucun repos avant ce tour. Absent sinon. */
  fromRound?: number;
  /** Équipe partie puis revenue : aucun repos de `from` inclus à `to` exclu (null : jusqu'à la fin). Absent sinon. */
  absentRounds?: [number, number | null][];
};

export type SnapshotMatch = {
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  dayIndex: number | null;
  /** Horaires du tour ou du bloc, ISO Europe/Paris. */
  start: string | null;
  end: string | null;
  workshopId: string;
  workshopLabel: string;
  locationLabel: string;
  groupId: string;
  /** Nom du groupe : libellés de ses catégories joints par « + ». */
  groupLabel: string;
  /** Groupe d'une seule catégorie seulement (lecteurs des instantanés anciens). */
  categoryId?: string;
  categoryLabel?: string;
  teams: {
    teamId: string;
    position: number;
    number: number | null;
    name: string;
    plannedAt: string | null;
  }[];
};

/**
 * Copie publiée du planning, servie telle quelle au public et au staff :
 * équipes (numéro, nom, catégorie), ateliers, terrains, horaires. Aucune
 * donnée de joueur·se ni prénom d'éducateur·rice.
 */
export type PublishedSnapshot = {
  generatedAt: string;
  tournament: SnapshotContext["tournament"];
  settings: { scenario: Scenario; oddTeamMode: "bye" | "trio"; roundMinutes: number };
  days: {
    dayIndex: number;
    date: string;
    startTime: string;
    targetEndTime: string | null;
    roundCount: number;
    categoryIds: string[] | null;
  }[];
  timeline: {
    dayIndex: number;
    kind: TimelineEntry["kind"];
    round: number | null;
    breakIndex: number | null;
    label: string;
    start: string;
    end: string;
  }[];
  rounds: { round: number; dayIndex: number; start: string; end: string }[];
  breaks: {
    breakIndex: number;
    dayIndex: number;
    afterRound: number;
    kind: BreakKind;
    label: string;
    minutes: number;
    workshopId: string | null;
    ruptureFormat: RuptureFormat | null;
    start: string | null;
    end: string | null;
  }[];
  matches: SnapshotMatch[];
  teams: SnapshotTeam[];
  workshops: {
    id: string;
    label: string;
    locationLabel: string;
    ruleType: string;
    durationMinutes: number;
    inRotation: boolean;
  }[];
  /** `groupId` : groupe de rencontre de la catégorie (lui-même pour un groupe seul). */
  categories: { id: string; label: string; groupId: string }[];
};

export function buildSnapshot(
  draft: ScheduleDraft,
  ctx: SnapshotContext,
): PublishedSnapshot {
  const timeline = computeTimeline(draft);
  const roundEntry = new Map<number, TimelineEntry>();
  const breakEntry = new Map<number, TimelineEntry>();
  for (const e of timeline) {
    if (e.round !== undefined) roundEntry.set(e.round, e);
    if (e.breakIndex !== undefined) breakEntry.set(e.breakIndex, e);
  }

  const teamById = new Map(ctx.teams.map((t) => [t.id, t]));
  const workshopById = new Map(ctx.workshops.map((w) => [w.id, w]));
  const categoryById = new Map(ctx.categories.map((c) => [c.id, c]));

  const usedTeams = new Set<string>();
  const usedWorkshops = new Set<string>();
  const usedCategories = new Set<string>();

  const matches: SnapshotMatch[] = draft.matches.map((m) => {
    const entry =
      m.phase === "rotation"
        ? m.round !== undefined
          ? roundEntry.get(m.round)
          : undefined
        : m.breakIndex !== undefined
          ? breakEntry.get(m.breakIndex)
          : undefined;
    const w = workshopById.get(m.workshopId);
    usedWorkshops.add(m.workshopId);
    const group = findGroup(ctx.groups, m.groupId);
    for (const c of group.categoryIds) usedCategories.add(c);
    const single = group.categoryIds.length === 1 ? group.categoryIds[0] : null;
    return {
      phase: m.phase,
      round: m.round ?? null,
      breakIndex: m.breakIndex ?? null,
      dayIndex: entry?.dayIndex ?? null,
      start: entry?.start ?? null,
      end: entry?.end ?? null,
      workshopId: m.workshopId,
      workshopLabel: w?.label ?? "",
      locationLabel: w?.locationLabel ?? "",
      groupId: m.groupId,
      groupLabel: groupLabel(group, ctx.categories),
      ...(single !== null && {
        categoryId: single,
        categoryLabel: categoryById.get(single)?.label ?? "",
      }),
      teams: [...m.teams]
        .sort((a, b) => a.position - b.position)
        .map((pt) => {
          usedTeams.add(pt.teamId);
          const t = teamById.get(pt.teamId);
          return {
            teamId: pt.teamId,
            position: pt.position,
            number: t?.number ?? null,
            name: t?.name ?? "",
            plannedAt: pt.plannedAt ?? null,
          };
        }),
    };
  });

  draft.breaks.forEach((b) => {
    if (b.workshopId) usedWorkshops.add(b.workshopId);
  });

  return {
    generatedAt: ctx.generatedAt,
    tournament: { ...ctx.tournament },
    settings: {
      scenario: draft.settings.scenario,
      oddTeamMode: draft.settings.oddTeamMode,
      roundMinutes: draft.roundMinutes,
    },
    days: [...draft.days]
      .sort((a, b) => a.dayIndex - b.dayIndex)
      .map((d) => ({
        dayIndex: d.dayIndex,
        date: d.date,
        startTime: d.startTime,
        targetEndTime: d.targetEndTime,
        roundCount: d.roundCount,
        categoryIds: d.categoryIds,
      })),
    timeline: timeline.map((e) => ({
      dayIndex: e.dayIndex,
      kind: e.kind,
      round: e.round ?? null,
      breakIndex: e.breakIndex ?? null,
      label: e.label,
      start: e.start,
      end: e.end,
    })),
    rounds: timeline
      .filter((e) => e.kind === "round" && e.round !== undefined)
      .map((e) => ({
        round: e.round!,
        dayIndex: e.dayIndex,
        start: e.start,
        end: e.end,
      })),
    breaks: draft.breaks.map((b, breakIndex) => ({
      breakIndex,
      dayIndex: b.dayIndex,
      afterRound: b.afterRound,
      kind: b.kind,
      label: b.label,
      minutes: b.minutes,
      workshopId: b.workshopId ?? null,
      ruptureFormat: b.ruptureFormat ?? null,
      start: breakEntry.get(breakIndex)?.start ?? null,
      end: breakEntry.get(breakIndex)?.end ?? null,
    })),
    matches,
    // Seules les équipes au planning : publish_schedule refuse toute autre.
    teams: ctx.teams
      .filter((t) => usedTeams.has(t.id))
      .map((t) => ({
        teamId: t.id,
        number: t.number,
        name: t.name,
        categoryId: t.categoryId,
        ...(t.fromRound !== undefined && { fromRound: t.fromRound }),
        ...(t.absentRounds !== undefined && t.absentRounds.length > 0 && { absentRounds: t.absentRounds }),
      })),
    workshops: ctx.workshops
      .filter((w) => usedWorkshops.has(w.id))
      .map((w) => ({
        id: w.id,
        label: w.label,
        locationLabel: w.locationLabel,
        ruleType: w.ruleType,
        durationMinutes: w.durationMinutes,
        inRotation: w.inRotation,
      })),
    categories: ctx.categories
      .filter((c) => usedCategories.has(c.id))
      .map((c) => ({ id: c.id, label: c.label, groupId: groupOf(ctx.groups, c.id) })),
  };
}

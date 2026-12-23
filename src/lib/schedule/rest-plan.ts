/**
 * Recalcul de la suite du planning, côté navigateur : ce qui est figé, ce qui
 * a changé dans la liste des équipes, ce que l'enregistrement envoie
 * (save_schedule_rest) et les équipes ajoutées de l'instantané publié.
 * Fonctions pures, sans le générateur (chargé par le seul Web Worker).
 */
import { detectConflicts, roundsOf, type Conflict } from "@/domain/schedule/conflicts";
import {
  addedTeamFromRounds,
  firstRecalculableRound,
  frozenBreakIndexes,
  rosterChanges,
  teamAbsences,
  type Absence,
  type LaunchedSlot,
} from "@/domain/schedule/rest";
import type { PlannedMatch, ScheduleDraft, TeamRef } from "@/domain/schedule/types";
import { rebuildRuptures } from "./build";

/** Forfait déclaré d'avance (match_forfeits) sur une rencontre enregistrée. */
export type AdvanceForfeit = {
  teamId: string;
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
};

/** État du tournoi lu par la page Planning (chargé). */
export type RestData = {
  /** `live_state.launched` : créneaux lancés au chrono, même arrêtés depuis. */
  launched: LaunchedSlot[];
  /** Tours dont une rencontre de rotation a un résultat saisi. */
  lockedRounds: number[];
  /** Blocs (ordre du brouillon) dont une rencontre a un résultat saisi. */
  lockedBreakIndexes: number[];
  /** Ateliers fermés (`workshops.closed_at`). */
  closedWorkshopIds: string[];
  /**
   * Groupes de rencontre dont une unité est qualifiée pour la phase finale (`final_brackets`) :
   * tout le groupe est figé, comme côté serveur (`_group_qualified`).
   */
  qualifiedGroupIds: string[];
  /** `teams.schedule_from_round` des équipes ajoutées par un recalcul. */
  fromRounds: Record<string, number>;
  /** `teams.schedule_absences` : équipes parties (puis revenues) lors d'un recalcul. */
  absences: Record<string, Absence[]>;
  /** Équipes de l'instantané publié (`published_snapshot.teams`). */
  publishedTeamIds: string[];
  advanceForfeits: AdvanceForfeit[];
};

export const EMPTY_REST_DATA: RestData = {
  launched: [],
  lockedRounds: [],
  lockedBreakIndexes: [],
  closedWorkshopIds: [],
  qualifiedGroupIds: [],
  fromRounds: {},
  absences: {},
  publishedTeamIds: [],
  advanceForfeits: [],
};

const CALCULATED = new Set(["confirmed", "present"]);

export type RestPlan = {
  /** Premier tour recalculable ; null si tous les tours ont commencé. */
  fromRound: number | null;
  /** Nombre de tours de rotation du planning. */
  totalRounds: number;
  /** Blocs gardés tels quels : lancés, avec un résultat, libres, ou joués par un groupe qualifié. */
  frozenBreaks: Set<number>;
  /** Liste précédente : instantané publié et rencontres enregistrées hors blocs libres. */
  previousTeamIds: string[];
  /** Équipes du calcul : confirmées ou présentes, hors groupes qualifiés. */
  calcTeams: TeamRef[];
  /** Équipes ajoutées (hors équipes seules dans leur catégorie). */
  added: TeamRef[];
  removed: TeamRef[];
  /** Équipes revenues, quand leur catégorie joue encore au moins deux tours recalculés. */
  returned: TeamRef[];
  alone: TeamRef[];
  /** Groupes qualifiés dont la liste d'équipes a changé (ils ne changent pas). */
  qualifiedTouched: string[];
  /** Forfaits déclarés d'avance sur des rencontres qui seront remplacées. */
  lostForfeits: AdvanceForfeit[];
  /** Le bandeau « La liste des équipes a changé » s'affiche. */
  bannerNeeded: boolean;
};

/** Tours ≥ `from` où la catégorie joue (jours sans restriction ou qui la citent). */
export function categoryRoundCount(draft: ScheduleDraft, categoryId: string, from = 1): number {
  return roundsOf(draft).filter(
    (r) => r.round >= from && (r.categoryIds === null || r.categoryIds.includes(categoryId)),
  ).length;
}

const isFreeBlock = (draft: ScheduleDraft, m: PlannedMatch) =>
  m.phase === "rupture" && m.breakIndex !== undefined && draft.breaks[m.breakIndex]?.ruptureFormat === "free";

/** Ce que le recalcul ferait du planning enregistré `saved`, avec la liste d'équipes `teams`. */
export function restPlan(saved: ScheduleDraft, teams: TeamRef[], data: RestData): RestPlan {
  const state = {
    launched: data.launched,
    lockedRounds: data.lockedRounds,
    lockedBreakIndexes: data.lockedBreakIndexes,
  };
  const fromRound = firstRecalculableRound(saved, state);
  // Groupe qualifié : une de ses unités l'est (même règle que _frozen_break_indexes).
  const qualifiedGroups = new Set(data.qualifiedGroupIds);
  const frozenBreaks = frozenBreakIndexes(saved, state);
  // Un groupe qualifié ne change pas : ses blocs ne sont pas reconstruits.
  for (const m of saved.matches)
    if (m.phase === "rupture" && m.breakIndex !== undefined && qualifiedGroups.has(m.groupId))
      frozenBreaks.add(m.breakIndex);

  // La table peut placer dans un bloc libre une équipe jamais planifiée : ces rencontres ne comptent pas.
  const counted = { ...saved, matches: saved.matches.filter((m) => !isFreeBlock(saved, m)) };
  const previousTeamIds = [
    ...new Set([...data.publishedTeamIds, ...counted.matches.flatMap((m) => m.teams.map((t) => t.teamId))]),
  ];
  const changes = rosterChanges(counted, teams, data.qualifiedGroupIds, fromRound, previousTeamIds);
  const alone = new Set(changes.alone.map((t) => t.id));
  const added = changes.added.filter((t) => !alone.has(t.id));
  const returned =
    fromRound === null ? [] : changes.returned.filter((t) => categoryRoundCount(saved, t.categoryId, fromRound) >= 2);

  const replaced = (f: AdvanceForfeit) =>
    fromRound !== null &&
    (f.phase === "rotation"
      ? (f.round ?? 0) >= fromRound
      : f.breakIndex !== null && !frozenBreaks.has(f.breakIndex) && saved.breaks[f.breakIndex]?.kind === "rupture");

  return {
    fromRound,
    totalRounds: roundsOf(saved).length,
    frozenBreaks,
    previousTeamIds,
    calcTeams: teams.filter((t) => CALCULATED.has(t.status) && !qualifiedGroups.has(t.groupId)),
    added,
    removed: changes.removed,
    returned,
    alone: changes.alone,
    qualifiedTouched: changes.qualifiedTouched,
    lostForfeits: data.advanceForfeits.filter(replaced),
    bannerNeeded: added.length + changes.removed.length + returned.length > 0,
  };
}

/**
 * Rencontres envoyées à save_schedule_rest : rotation des tours ≥ `fromRound`
 * et ruptures des blocs non figés. Jamais celles des tours ou blocs figés,
 * ni des blocs libres (le serveur les refuse).
 */
export function restPayload(draft: ScheduleDraft, fromRound: number, frozenBreaks: Set<number>): PlannedMatch[] {
  return draft.matches.filter((m) =>
    m.phase === "rotation"
      ? (m.round ?? 0) >= fromRound
      : m.breakIndex !== undefined &&
        !frozenBreaks.has(m.breakIndex) &&
        draft.breaks[m.breakIndex]?.kind === "rupture" &&
        draft.breaks[m.breakIndex]?.ruptureFormat !== "free",
  );
}

/** Rencontres figées (tours < `fromRound`, blocs figés), dans l'ordre du brouillon. */
function frozenMatches(draft: ScheduleDraft, fromRound: number, frozenBreaks: Set<number>): PlannedMatch[] {
  const kept = new Set(restPayload(draft, fromRound, frozenBreaks));
  return draft.matches.filter((m) => !kept.has(m));
}

/**
 * Brouillon de l'instantané publié avec save_schedule_rest : rencontres figées
 * du planning enregistré (`saved`, ce que garde la base) et rencontres
 * envoyées ; jours, blocs et réglages enregistrés (le serveur ne les change pas).
 */
export function restSnapshotDraft(
  saved: ScheduleDraft,
  draft: ScheduleDraft,
  fromRound: number,
  frozenBreaks: Set<number>,
): ScheduleDraft {
  const matches = [...frozenMatches(saved, fromRound, frozenBreaks), ...restPayload(draft, fromRound, frozenBreaks)];
  const rotation = matches
    .filter((m) => m.phase === "rotation")
    .sort((a, b) => (a.round ?? 0) - (b.round ?? 0));
  const ruptures = matches
    .filter((m) => m.phase === "rupture")
    .sort((a, b) => (a.breakIndex ?? 0) - (b.breakIndex ?? 0));
  return { ...saved, matches: [...rotation, ...ruptures] };
}

/**
 * Rencontres envoyées placées sur un atelier fermé (`closedWorkshopIds`) :
 * bloquantes, le serveur les refuse (une retouche de la grille peut en créer).
 */
export function closedWorkshopConflicts(
  draft: ScheduleDraft,
  workshops: { id: string; label: string }[],
  fromRound: number,
  frozenBreaks: Set<number>,
  closedWorkshopIds: string[],
): Conflict[] {
  if (closedWorkshopIds.length === 0) return [];
  const closed = new Set(closedWorkshopIds);
  const label = new Map(workshops.map((w) => [w.id, w.label]));
  return restPayload(draft, fromRound, frozenBreaks)
    .filter((m) => closed.has(m.workshopId))
    .map((m) => {
      const where =
        m.phase === "rotation"
          ? `Tour ${m.round}`
          : `Bloc « ${(m.breakIndex !== undefined && draft.breaks[m.breakIndex]?.label) || "rupture"} »`;
      return {
        level: "blocking" as const,
        code: "WORKSHOP_INVALID" as const,
        ...(m.phase === "rotation" && m.round !== undefined && { round: m.round }),
        workshopId: m.workshopId,
        teamIds: m.teams.map((t) => t.teamId),
        message: `${where} : l'atelier ${label.get(m.workshopId) ?? "inconnu"} est fermé, aucune rencontre ne peut y être placée.`,
      };
    });
}

/**
 * Conflits bloquants de la suite du planning : ceux des seules rencontres
 * envoyées (et du déroulé), plus celles placées sur un atelier fermé. Un
 * conflit entièrement dans un tour ou un bloc figé (équipe refusée après
 * avoir joué le tour 1) ne bloque pas : rien n'y change.
 */
export function restBlockingConflicts(
  draft: ScheduleDraft,
  ctx: Parameters<typeof detectConflicts>[1],
  fromRound: number,
  frozenBreaks: Set<number>,
  closedWorkshopIds: string[] = [],
): Conflict[] {
  return [
    ...detectConflicts({ ...draft, matches: restPayload(draft, fromRound, frozenBreaks) }, ctx).filter(
      (c) => c.level === "blocking",
    ),
    ...closedWorkshopConflicts(draft, ctx.workshops, fromRound, frozenBreaks, closedWorkshopIds),
  ];
}

/**
 * Clé d'une rencontre : tour ou bloc, atelier, groupe et équipes dans
 * l'ordre de passage. Les horaires de passage n'y figurent pas (relus de la
 * base, leur forme peut différer sans que la rencontre change).
 */
function matchKey(m: PlannedMatch): string {
  const teams = [...m.teams].sort((a, b) => a.position - b.position).map((t) => t.teamId);
  const slot = m.phase === "rotation" ? `r${m.round ?? ""}` : `b${m.breakIndex ?? ""}`;
  return JSON.stringify([slot, m.workshopId, m.groupId, teams]);
}

/** Vrai si `next` garde à l'identique les rencontres figées de `current`. */
export function keepsFrozen(
  current: ScheduleDraft,
  next: ScheduleDraft,
  fromRound: number,
  frozenBreaks: Set<number>,
): boolean {
  const keys = (d: ScheduleDraft) => frozenMatches(d, fromRound, frozenBreaks).map(matchKey).sort();
  const a = keys(current);
  const b = keys(next);
  return a.length === b.length && a.every((k, i) => k === b[i]);
}

/**
 * Retouche après un recalcul : ruptures des blocs non figés reconstruites avec
 * les seules équipes du calcul, aucune sur un atelier fermé ; celles des blocs
 * figés gardées telles quelles.
 */
export function rebuildRestRuptures(
  draft: ScheduleDraft,
  calcTeams: TeamRef[],
  frozenBreaks: Set<number>,
  closedWorkshopIds: string[] = [],
): ScheduleDraft {
  const closed = new Set(closedWorkshopIds);
  const frozen = draft.matches.filter(
    (m) => m.phase === "rupture" && m.breakIndex !== undefined && frozenBreaks.has(m.breakIndex),
  );
  const rebuilt = rebuildRuptures(draft, calcTeams).draft.matches;
  const rotation = rebuilt.filter((m) => m.phase === "rotation");
  const ruptures = [
    ...rebuilt.filter(
      (m) =>
        m.phase === "rupture" &&
        (m.breakIndex === undefined || !frozenBreaks.has(m.breakIndex)) &&
        !closed.has(m.workshopId),
    ),
    ...frozen,
  ].sort((a, b) => (a.breakIndex ?? 0) - (b.breakIndex ?? 0));
  return { ...draft, matches: [...rotation, ...ruptures] };
}

/**
 * Équipes de l'instantané avec leur premier tour (`fromRound`) et leurs
 * absences (`absentRounds`) quand elles existent.
 */
export function withRestRounds(
  teams: TeamRef[],
  fromRounds: Record<string, number>,
  absences: Record<string, Absence[]> = {},
): (TeamRef & { fromRound?: number; absentRounds?: Absence[] })[] {
  return teams.map((t) => {
    const from = Object.hasOwn(fromRounds, t.id) ? { fromRound: fromRounds[t.id] } : null;
    const absent = Object.hasOwn(absences, t.id) && absences[t.id].length > 0 ? { absentRounds: absences[t.id] } : null;
    return from || absent ? { ...t, ...from, ...absent } : t;
  });
}

/** Premiers tours de l'instantané publié après l'enregistrement de `payload` à partir de `fromRound`. */
export function restFromRounds(
  plan: Pick<RestPlan, "previousTeamIds">,
  payload: PlannedMatch[],
  fromRound: number,
  existing: Record<string, number>,
): Record<string, number> {
  // Tout recalculé (fromRound = 1) : le serveur efface les premiers tours.
  return fromRound <= 1 ? {} : addedTeamFromRounds(plan.previousTeamIds, payload, fromRound, existing);
}

/** Absences de l'instantané publié après l'enregistrement de `payload` à partir de `fromRound`. */
export function restAbsences(
  plan: Pick<RestPlan, "previousTeamIds">,
  teams: TeamRef[],
  payload: PlannedMatch[],
  fromRound: number,
  existing: Record<string, Absence[]>,
): Record<string, Absence[]> {
  // Tout recalculé (fromRound = 1) : le serveur efface les absences.
  return teamAbsences(plan.previousTeamIds, teams, payload, fromRound, existing);
}

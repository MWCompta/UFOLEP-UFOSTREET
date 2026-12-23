/**
 * Recalcul de la suite du planning : ce qui est figé, ce qui a changé dans la
 * liste des équipes et le premier tour des équipes ajoutées.
 */
import { roundsOf } from "./conflicts";
import type { PlannedMatch, ScheduleDraft, TeamRef } from "./types";

/** Créneau lancé au chrono, même forme que `public_live.launched`. */
export type LaunchedSlot = {
  dayIndex: number;
  kind: "round" | "break" | "final";
  round?: number | null;
  breakIndex?: number | null;
};

export type FrozenState = {
  launched: LaunchedSlot[];
  /** Tours dont une rencontre de rotation a un résultat saisi. */
  lockedRounds: number[];
  /** Blocs (indices dans `draft.breaks`) dont une rencontre a un résultat saisi. */
  lockedBreakIndexes: number[];
};

const ELIGIBLE = new Set(["confirmed", "present"]);

/**
 * Premier tour recalculable : ni lui ni aucun tour suivant n'a été lancé ou
 * n'a de résultat. 1 si rien n'est figé, `null` si tous les tours le sont.
 */
export function firstRecalculableRound(draft: ScheduleDraft, state: FrozenState): number | null {
  const lastFrozen = Math.max(
    0,
    ...state.lockedRounds,
    ...state.launched.map((s) => (s.kind === "round" ? (s.round ?? 0) : 0)),
  );
  return lastFrozen >= roundsOf(draft).length ? null : lastFrozen + 1;
}

/** Blocs à ne pas reconstruire : lancés, avec un résultat, ou au format libre. */
export function frozenBreakIndexes(draft: ScheduleDraft, state: FrozenState): Set<number> {
  const frozen = new Set(state.lockedBreakIndexes);
  for (const s of state.launched)
    if (s.kind === "break" && typeof s.breakIndex === "number") frozen.add(s.breakIndex);
  draft.breaks.forEach((b, index) => {
    if (b.ruptureFormat === "free") frozen.add(index);
  });
  return frozen;
}

/**
 * Écart entre le planning enregistré et la liste des équipes. Les équipes
 * d'une catégorie qualifiée ne changent pas : la catégorie est seulement
 * signalée dans `qualifiedTouched`.
 *
 * `fromRound` : premier tour recalculable (`firstRecalculableRound`) ; une
 * équipe partie qui ne joue plus que des tours figés n'est plus signalée.
 * `previousTeamIds` : liste précédente (instantané publié) ; une équipe qui y
 * figure, ou dans une rencontre enregistrée, n'est pas une équipe ajoutée.
 */
export function rosterChanges(
  saved: ScheduleDraft,
  teams: TeamRef[],
  qualifiedCategoryIds: string[],
  fromRound: number | null = 1,
  previousTeamIds: Iterable<string> = [],
): { added: TeamRef[]; removed: TeamRef[]; alone: TeamRef[]; qualifiedTouched: string[] } {
  const scheduled = new Set(saved.matches.flatMap((m) => m.teams.map((t) => t.teamId)));
  const stillToPlay = new Set(
    saved.matches
      .filter((m) => m.phase === "rotation" && fromRound !== null && (m.round ?? 0) >= fromRound)
      .flatMap((m) => m.teams.map((t) => t.teamId)),
  );
  const eligible = teams.filter((t) => ELIGIBLE.has(t.status));
  const previous = new Set([...previousTeamIds, ...scheduled]);
  const added = eligible.filter((t) => !previous.has(t.id));
  const removed = teams.filter((t) => !ELIGIBLE.has(t.status) && stillToPlay.has(t.id));
  const alone = eligible.filter((t) => eligible.every((o) => o === t || o.categoryId !== t.categoryId));

  const qualified = new Set(qualifiedCategoryIds);
  const open = (t: TeamRef) => !qualified.has(t.categoryId);
  return {
    added: added.filter(open),
    removed: removed.filter(open),
    alone: alone.filter(open),
    qualifiedTouched: qualifiedCategoryIds.filter((c) => [...added, ...removed].some((t) => t.categoryId === c)),
  };
}

/**
 * Premier tour des équipes ajoutées, après un recalcul à partir de `fromRound`.
 *
 * - `previousTeamIds` : toutes les équipes du planning avant ce recalcul, soit
 *   la liste de l'instantané publié ET les équipes de chaque rencontre
 *   enregistrée (tous tours, ruptures comprises). Une équipe au repos pendant
 *   tous les tours figés n'est donc pas « ajoutée ».
 * - `existing` : premiers tours déjà enregistrés, conservés ; avancés à
 *   `fromRound` si l'équipe rejoue avant.
 *
 * Vide quand tout est recalculé (`fromRound` = 1) : plus aucun handicap.
 */
export function addedTeamFromRounds(
  previousTeamIds: Iterable<string>,
  newMatches: PlannedMatch[],
  fromRound: number,
  existing: Record<string, number> = {},
): Record<string, number> {
  if (fromRound <= 1) return {};
  const previous = new Set(previousTeamIds);
  const result = { ...existing };
  for (const m of newMatches) {
    if (m.phase !== "rotation" || m.round === undefined || m.round < fromRound) continue;
    for (const { teamId } of m.teams) {
      if (teamId in result) result[teamId] = Math.min(result[teamId], fromRound);
      else if (!previous.has(teamId)) result[teamId] = fromRound;
    }
  }
  return result;
}

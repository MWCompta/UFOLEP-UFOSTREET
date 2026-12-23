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
 */
export function rosterChanges(
  saved: ScheduleDraft,
  teams: TeamRef[],
  qualifiedCategoryIds: string[],
  fromRound: number | null = 1,
): { added: TeamRef[]; removed: TeamRef[]; alone: TeamRef[]; qualifiedTouched: string[] } {
  const scheduled = new Set(saved.matches.flatMap((m) => m.teams.map((t) => t.teamId)));
  const stillToPlay = new Set(
    saved.matches
      .filter((m) => m.phase === "rotation" && fromRound !== null && (m.round ?? 0) >= fromRound)
      .flatMap((m) => m.teams.map((t) => t.teamId)),
  );
  const eligible = teams.filter((t) => ELIGIBLE.has(t.status));
  const added = eligible.filter((t) => !scheduled.has(t.id));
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
 * Premier tour des équipes ajoutées par un recalcul à partir de `fromRound` :
 * celles qui jouent un tour recalculé sans figurer dans aucun tour figé. Vide
 * quand tout est recalculé (`fromRound` = 1).
 */
export function addedTeamFromRounds(
  frozenMatches: PlannedMatch[],
  newMatches: PlannedMatch[],
  fromRound: number,
): Record<string, number> {
  if (fromRound <= 1) return {};
  const idsOf = (matches: PlannedMatch[], keep: (round: number) => boolean) =>
    matches
      .filter((m) => m.phase === "rotation" && m.round !== undefined && keep(m.round))
      .flatMap((m) => m.teams.map((t) => t.teamId));
  const before = new Set(idsOf(frozenMatches, (r) => r < fromRound));
  return Object.fromEntries(
    idsOf(newMatches, (r) => r >= fromRound)
      .filter((id) => !before.has(id))
      .map((id) => [id, fromRound]),
  );
}

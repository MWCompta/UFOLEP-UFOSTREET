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
 * d'un groupe qualifié (`qualifiedGroupIds` : une unité du groupe a un tableau
 * final) ne changent pas : le groupe est seulement signalé dans
 * `qualifiedTouched` (ajout, départ ou retour, même quand tous les tours sont
 * figés).
 *
 * `fromRound` : premier tour recalculable (`firstRecalculableRound`) ; une
 * équipe partie qui ne joue plus que des tours figés n'est plus signalée.
 * `previousTeamIds` : liste précédente (instantané publié) ; une équipe qui y
 * figure, ou dans une rencontre enregistrée, n'est pas une équipe ajoutée.
 * `returned` : équipes de cette liste qui ne jouent aucun tour recalculable
 * alors que leur groupe y joue (forfait annulé).
 */
export function rosterChanges(
  saved: ScheduleDraft,
  teams: TeamRef[],
  qualifiedGroupIds: string[],
  fromRound: number | null = 1,
  previousTeamIds: Iterable<string> = [],
): {
  added: TeamRef[];
  removed: TeamRef[];
  returned: TeamRef[];
  alone: TeamRef[];
  qualifiedTouched: string[];
} {
  const scheduled = new Set(saved.matches.flatMap((m) => m.teams.map((t) => t.teamId)));
  const remaining = saved.matches.filter(
    (m) => m.phase === "rotation" && fromRound !== null && (m.round ?? 0) >= fromRound,
  );
  const stillToPlay = new Set(remaining.flatMap((m) => m.teams.map((t) => t.teamId)));
  const stillPlaying = new Set(remaining.map((m) => m.groupId));
  const eligible = teams.filter((t) => ELIGIBLE.has(t.status));
  const previous = new Set([...previousTeamIds, ...scheduled]);
  const added = eligible.filter((t) => !previous.has(t.id));
  const removed = teams.filter((t) => !ELIGIBLE.has(t.status) && stillToPlay.has(t.id));
  const returned = eligible.filter(
    (t) => previous.has(t.id) && stillPlaying.has(t.groupId) && !stillToPlay.has(t.id),
  );
  // Seule dans son groupe de rencontre (pas seulement dans sa catégorie).
  const alone = eligible.filter((t) => eligible.every((o) => o === t || o.groupId !== t.groupId));

  const qualified = new Set(qualifiedGroupIds);
  const open = (t: TeamRef) => !qualified.has(t.groupId);
  // Groupe qualifié : un départ compte quel que soit son tour.
  const left = teams.filter((t) => !ELIGIBLE.has(t.status) && scheduled.has(t.id));
  const changed = new Set([...added, ...left, ...returned].map((t) => t.groupId));
  return {
    added: added.filter(open),
    removed: removed.filter(open),
    returned: returned.filter(open),
    alone: alone.filter(open),
    qualifiedTouched: qualifiedGroupIds.filter((g) => changed.has(g)),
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
 * Les rencontres de rupture comptent : une équipe au repos à tous les tours
 * recalculés mais placée dans un bloc reconstruit est bien ajoutée.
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
    if (m.phase === "rotation" && (m.round ?? 0) < fromRound) continue;
    for (const { teamId } of m.teams) {
      if (teamId in result) result[teamId] = Math.min(result[teamId], fromRound);
      else if (!previous.has(teamId)) result[teamId] = fromRound;
    }
  }
  return result;
}

/** Tours sans repos d'une équipe partie : de `from` inclus à `to` exclu (null : jusqu'à la fin). */
export type Absence = [from: number, to: number | null];

/**
 * Absences des équipes après un recalcul à partir de `fromRound` (même règle
 * que save_schedule_rest, `teams.schedule_absences`) :
 * - une équipe de la liste précédente (`previousTeamIds`) qui n'est plus
 *   confirmée ni présente et ne joue aucune rencontre de `newMatches` est
 *   absente à partir de `fromRound` (absence ouverte), sauf si elle l'est déjà ;
 * - une équipe confirmée ou présente dont l'absence est ouverte et qui rejoue
 *   dans `newMatches` revient à `fromRound` : l'absence se ferme (supprimée si
 *   elle commençait à ce tour) ;
 * - `existing` : absences déjà enregistrées, gardées sinon.
 *
 * Le classement ne compte aucun repos pendant une absence : une équipe revenue
 * ne gagne pas de points pour les tours qu'elle n'a pas joués.
 * Vide quand tout est recalculé (`fromRound` = 1).
 */
export function teamAbsences(
  previousTeamIds: Iterable<string>,
  teams: TeamRef[],
  newMatches: PlannedMatch[],
  fromRound: number,
  existing: Record<string, Absence[]> = {},
): Record<string, Absence[]> {
  if (fromRound <= 1) return {};
  const previous = new Set(previousTeamIds);
  const playing = new Set(
    newMatches
      .filter((m) => m.phase !== "rotation" || (m.round ?? 0) >= fromRound)
      .flatMap((m) => m.teams.map((t) => t.teamId)),
  );
  const result: Record<string, Absence[]> = {};
  for (const [id, list] of Object.entries(existing)) if (list.length > 0) result[id] = list;
  for (const t of teams) {
    const list = result[t.id] ?? [];
    const open = list.some(([, to]) => to === null);
    if (!ELIGIBLE.has(t.status)) {
      if (previous.has(t.id) && !playing.has(t.id) && !open) result[t.id] = [...list, [fromRound, null]];
    } else if (open && playing.has(t.id)) {
      const closed = list.flatMap(([from, to]): Absence[] =>
        to !== null ? [[from, to]] : from < fromRound ? [[from, fromRound]] : [],
      );
      if (closed.length > 0) result[t.id] = closed;
      else delete result[t.id];
    }
  }
  return result;
}

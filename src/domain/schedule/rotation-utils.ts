import type { PlannedMatch, TeamRef, WorkshopRef } from "./types";

export type RotationRound = {
  round: number;
  /** null = toutes les catégories jouent ce tour. */
  categoryIds: string[] | null;
  /** La contrainte (1) (visite de chaque atelier) recommence à ce tour. */
  resetVisits?: boolean;
};

/**
 * Passé figé d'un recalcul : rencontres de rotation des tours déjà commencés
 * (tours < F), qui comptent dans le coût et la qualité sans être déplacées.
 * `rounds` : ces tours (catégories qui jouent, reprise des visites) ; à
 * défaut, déduits des rencontres, sans reprise des visites.
 */
export type RotationHistory = { matches: PlannedMatch[]; rounds?: RotationRound[] };

/** Tours du passé figé, dans l'ordre. */
export function historyRounds(history: RotationHistory | undefined): RotationRound[] {
  if (!history) return [];
  if (history.rounds) return history.rounds;
  const categories = new Map<number, Set<string>>();
  for (const m of history.matches) {
    if (m.phase !== "rotation" || m.round === undefined) continue;
    const set = categories.get(m.round) ?? new Set<string>();
    set.add(m.categoryId);
    categories.set(m.round, set);
  }
  return [...categories.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, set]) => ({ round, categoryIds: [...set] }));
}

/** Équipes présentes au passé figé : celles qui y ont au moins une rencontre. */
export function historyTeams(history: RotationHistory | undefined): Set<string> {
  return new Set(
    (history?.matches ?? [])
      .filter((m) => m.phase === "rotation")
      .flatMap((m) => m.teams.map((t) => t.teamId)),
  );
}

/** Règle d'atelier qui n'admet pas de rencontre à trois. */
export const TRIO_RULE_EXCLUDED = "versus";

/** Ateliers utilisés par la rotation. */
export function rotationWorkshops(workshops: WorkshopRef[]): WorkshopRef[] {
  return workshops.filter((w) => w.inRotation);
}

/** Catégories jouant un tour (null = toutes celles des équipes), sans doublon. */
export function roundCategories(
  round: RotationRound,
  allCategories: string[],
): string[] {
  if (round.categoryIds === null) return allCategories;
  return allCategories.filter((c) => round.categoryIds!.includes(c));
}

/** Catégories des équipes, dans l'ordre de première apparition. */
export function categoriesOf(teams: TeamRef[]): string[] {
  return [...new Set(teams.map((t) => t.categoryId))];
}

/** Index de période de visites de chaque tour (incrémenté à chaque resetVisits). */
export function visitSegments(rounds: RotationRound[]): number[] {
  let seg = 0;
  return rounds.map((r, i) => {
    if (i > 0 && r.resetVisits) seg++;
    return seg;
  });
}

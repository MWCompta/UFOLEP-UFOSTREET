import type { TeamRef, WorkshopRef } from "./types";

export type RotationRound = {
  round: number;
  /** null = toutes les catégories jouent ce tour. */
  categoryIds: string[] | null;
  /** La contrainte (1) (visite de chaque atelier) recommence à ce tour. */
  resetVisits?: boolean;
};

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

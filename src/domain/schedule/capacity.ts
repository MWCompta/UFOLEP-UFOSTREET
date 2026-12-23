import {
  categoriesOf,
  roundCategories,
  rotationWorkshops,
  TRIO_RULE_EXCLUDED,
  visitSegments,
  type RotationRound,
} from "./rotation-utils";
import type { TeamRef, WorkshopRef } from "./types";

export type CapacityInput = {
  rounds: RotationRound[];
  teams: TeamRef[];
  workshops: WorkshopRef[];
  oddTeamMode: "bye" | "trio";
};

export type Allocation = { categoryId: string; matches: number; trio: boolean };

/**
 * Nombre de rencontres par catégorie sur un tour : ⌊n/2⌋ chacune, réduit
 * au prorata si les ateliers manquent ; une rencontre à trois (mode trio,
 * effectif impair) seulement s'il reste un atelier non « versus ».
 */
function allocateRound(
  categories: { id: string; size: number }[],
  workshopCount: number,
  trioWorkshopCount: number,
  oddTeamMode: "bye" | "trio",
): Allocation[] {
  const wanted = categories.map((c) =>
    c.size >= 2 ? Math.floor(c.size / 2) : 0,
  );
  const total = wanted.reduce((a, b) => a + b, 0);
  let counts = wanted;
  if (total > workshopCount) {
    const quotas = wanted.map((d) => (workshopCount * d) / total);
    counts = quotas.map(Math.floor);
    let left = workshopCount - counts.reduce((a, b) => a + b, 0);
    const order = quotas
      .map((q, i) => ({ i, frac: q - Math.floor(q) }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (const { i } of order) {
      if (left === 0) break;
      counts[i]++;
      left--;
    }
  }
  let triosLeft = trioWorkshopCount;
  return categories.map((c, i) => {
    const trio =
      oddTeamMode === "trio" &&
      c.size % 2 === 1 &&
      c.size >= 3 &&
      counts[i] === wanted[i] &&
      triosLeft > 0;
    if (trio) triosLeft--;
    return { categoryId: c.id, matches: counts[i], trio };
  });
}

export type Plan = {
  categories: string[];
  teamsByCategory: Map<string, TeamRef[]>;
  workshops: WorkshopRef[];
  segments: number[];
  allocations: Allocation[][];
};

export function plan(input: CapacityInput): Plan {
  const workshops = rotationWorkshops(input.workshops);
  const trioCount = workshops.filter(
    (w) => w.ruleType !== TRIO_RULE_EXCLUDED,
  ).length;
  const categories = categoriesOf(input.teams);
  const teamsByCategory = new Map<string, TeamRef[]>(
    categories.map((c) => [c, input.teams.filter((t) => t.categoryId === c)]),
  );
  const allocations = input.rounds.map((r) =>
    allocateRound(
      roundCategories(r, categories).map((id) => ({
        id,
        size: teamsByCategory.get(id)!.length,
      })),
      workshops.length,
      trioCount,
      input.oddTeamMode,
    ),
  );
  return {
    categories,
    teamsByCategory,
    workshops,
    segments: visitSegments(input.rounds),
    allocations,
  };
}

/**
 * Par période de visites et par catégorie (d'au moins deux équipes) :
 * places en rencontre et nombre de tours joués ; par catégorie : nombre de
 * paires d'adversaires formées (une rencontre à trois en forme trois).
 */
export function categoryLoads(p: Plan) {
  type Placement = {
    segment: number;
    categoryId: string;
    size: number;
    placed: number;
    rounds: number;
  };
  type Meeting = { categoryId: string; size: number; count: number };
  const placements = new Map<string, Placement>();
  const meetings = new Map<string, Meeting>();
  const restingPerRound = p.allocations.map((alloc, r) => {
    let resting = 0;
    for (const a of alloc) {
      const size = p.teamsByCategory.get(a.categoryId)!.length;
      if (size < 2) continue;
      const placed = 2 * a.matches + (a.trio ? 1 : 0);
      resting += size - placed;
      const key = `${p.segments[r]}|${a.categoryId}`;
      const pl = placements.get(key) ?? {
        segment: p.segments[r],
        categoryId: a.categoryId,
        size,
        placed: 0,
        rounds: 0,
      };
      pl.placed += placed;
      if (placed > 0) pl.rounds++;
      placements.set(key, pl);
      const m = meetings.get(a.categoryId) ?? {
        categoryId: a.categoryId,
        size,
        count: 0,
      };
      m.count += a.matches + (a.trio ? 2 : 0);
      meetings.set(a.categoryId, m);
    }
    return resting;
  });
  return {
    placements: [...placements.values()],
    meetings: [...meetings.values()],
    restingPerRound,
  };
}

/**
 * À afficher avant génération : équipes au repos par tour (au plus) et
 * impossibilité de faire visiter tous les ateliers à toutes les équipes.
 */
export function capacityNotice(input: CapacityInput): {
  restingPerRound: number;
  workshopsUnreachable: boolean;
} {
  const p = plan(input);
  const loads = categoryLoads(p);
  return {
    restingPerRound: Math.max(0, ...loads.restingPerRound),
    workshopsUnreachable: loads.placements.some(
      (l) => l.placed < p.workshops.length * l.size,
    ),
  };
}

import { createRng, shuffle } from "./random";
import type {
  PlannedMatch,
  PlannedTeam,
  RuptureFormat,
  ScheduleBreak,
  TeamRef,
} from "./types";

export type RuptureInput = {
  /** Indice du bloc dans `ScheduleDraft.breaks` (base 0). */
  breakIndex: number;
  brk: ScheduleBreak;
  /** Début du bloc, ISO. */
  blockStart: string;
  teams: TeamRef[];
  categoryIds: string[];
  /** Paires d'équipes qui se sont déjà rencontrées (ordre indifférent). */
  priorOpponents: [string, string][];
  /** Durée d'un passage ; par défaut durée du bloc / nombre d'équipes de la catégorie. */
  passageMinutes?: number;
  seed: number;
};

/** Le pré-réglage vient de la base ; la valeur stockée fait foi. */
export function defaultRuptureFormat(
  _activityName: string,
  stored: RuptureFormat,
): RuptureFormat {
  return stored;
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const SEARCH_BUDGET = 20000;

/**
 * Découpe en duels (et un trio si le nombre est impair) sans paire interdite.
 * Recherche par retour arrière bornée ; null si aucune solution stricte n'est trouvée.
 */
function groupAvoiding(
  order: string[],
  forbidden: Set<string>,
): string[][] | null {
  let budget = SEARCH_BUDGET;
  const ok = (a: string, b: string) => !forbidden.has(pairKey(a, b));

  const solve = (rest: string[]): string[][] | null => {
    if (rest.length === 0) return [];
    if (rest.length === 1) return [rest];
    if (rest.length === 3) {
      const [a, b, c] = rest;
      return ok(a, b) && ok(a, c) && ok(b, c) ? [rest] : null;
    }
    if (budget-- <= 0) return null;
    const [first, ...others] = rest;
    for (let i = 0; i < others.length; i++) {
      if (!ok(first, others[i])) continue;
      const tail = others.filter((_, j) => j !== i);
      const sub = solve(tail);
      if (sub) return [[first, others[i]], ...sub];
    }
    return null;
  };

  return solve(order);
}

/** Repli : découpage dans l'ordre mélangé, le dernier groupe est un trio si impair. */
function groupInOrder(order: string[]): string[][] {
  const groups: string[][] = [];
  let i = 0;
  while (i < order.length) {
    const left = order.length - i;
    const size = left === 3 || left === 1 ? left : 2;
    groups.push(order.slice(i, i + size));
    i += size;
  }
  return groups;
}

function toTeams(
  ids: string[],
  plannedAt?: (index: number) => string,
): PlannedTeam[] {
  return ids.map((teamId, i) => ({
    teamId,
    position: i + 1,
    ...(plannedAt ? { plannedAt: plannedAt(i) } : {}),
  }));
}

export function buildRuptureMatches(input: RuptureInput): PlannedMatch[] {
  const { brk, breakIndex, blockStart, categoryIds, priorOpponents } = input;
  const format = brk.ruptureFormat;
  if (!format || format === "free" || !brk.workshopId) return [];

  const workshopId = brk.workshopId;
  const rng = createRng(input.seed);
  const forbidden = new Set(priorOpponents.map(([a, b]) => pairKey(a, b)));
  const startMs = Date.parse(blockStart);
  const matches: PlannedMatch[] = [];
  let offsetMinutes = 0;

  for (const categoryId of categoryIds) {
    const ids = input.teams
      .filter((t) => t.categoryId === categoryId)
      .map((t) => t.id);
    if (ids.length === 0) continue;
    const make = (teams: PlannedTeam[]): PlannedMatch => ({
      phase: "rupture",
      breakIndex,
      workshopId,
      categoryId,
      teams,
    });

    if (format === "together") {
      matches.push(make(toTeams(ids)));
    } else if (format === "duels") {
      const order = shuffle(rng, [...ids]);
      const groups = groupAvoiding(order, forbidden) ?? groupInOrder(order);
      for (const g of groups) matches.push(make(toTeams(g)));
    } else {
      const step = Math.max(
        1,
        input.passageMinutes ?? Math.floor(brk.minutes / ids.length),
      );
      const order = shuffle(rng, [...ids]);
      const base = offsetMinutes;
      matches.push(
        make(
          toTeams(order, (i) =>
            new Date(startMs + (base + i * step) * 60000).toISOString(),
          ),
        ),
      );
      offsetMinutes += order.length * step;
    }
  }
  return matches;
}

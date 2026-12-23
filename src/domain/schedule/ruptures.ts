import { createRng, shuffle } from "./random";
import { toParisIso } from "./timeline";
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
  /** Groupes de rencontre du bloc : une rupture rassemble les équipes d'un groupe. */
  groupIds: string[];
  /** Paires d'équipes qui se sont déjà rencontrées (ordre indifférent). */
  priorOpponents: [string, string][];
  /** Durée d'un passage ; par défaut durée du bloc / nombre d'équipes du bloc. */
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
    // Effectif impair : le trio reste à former, l'équipe de tête peut en faire partie.
    if (rest.length % 2 === 1) {
      for (let i = 0; i < others.length; i++) {
        if (!ok(first, others[i])) continue;
        for (let j = i + 1; j < others.length; j++) {
          if (!ok(first, others[j]) || !ok(others[i], others[j])) continue;
          const sub = solve(others.filter((_, k) => k !== i && k !== j));
          if (sub) return [[first, others[i], others[j]], ...sub];
        }
      }
    }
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

const parisParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Instant -> date et minutes depuis minuit, en heure murale Europe/Paris. */
function parisWall(ms: number): { date: string; minutes: number } {
  const p = Object.fromEntries(
    parisParts.formatToParts(new Date(ms)).map((x) => [x.type, x.value]),
  );
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

function validate(input: RuptureInput): number {
  const startMs = Date.parse(input.blockStart);
  if (
    Number.isNaN(startMs) ||
    (input.passageMinutes !== undefined &&
      !(Number.isInteger(input.passageMinutes) && input.passageMinutes > 0))
  ) {
    throw new Error("RUPTURE_INPUT_INVALID");
  }
  return startMs;
}

/** Pas d'un passage : celui demandé, sinon durée du bloc / équipes de tous les groupes (au moins 1). */
function passageStep(input: RuptureInput, teamCount: number): number {
  return (
    input.passageMinutes ??
    Math.max(1, Math.floor(input.brk.minutes / Math.max(1, teamCount)))
  );
}

function countTeams(input: RuptureInput, groupIds: string[]): number {
  return input.teams.filter((t) => groupIds.includes(t.groupId)).length;
}

/**
 * Minutes de dépassement du bloc par les passages (0 si tout tient).
 * Non nul seulement quand le plancher d'une minute par passage, ou un
 * `passageMinutes` explicite, dépasse la durée du bloc.
 */
export function passagesOverrun(input: RuptureInput): number {
  validate(input);
  const total = countTeams(input, [...new Set(input.groupIds)]);
  return Math.max(0, total * passageStep(input, total) - input.brk.minutes);
}

export function buildRuptureMatches(input: RuptureInput): PlannedMatch[] {
  const { brk, breakIndex, priorOpponents } = input;
  const startMs = validate(input);
  const format = brk.ruptureFormat;
  if (!format || format === "free" || !brk.workshopId) return [];

  const workshopId = brk.workshopId;
  const groupIds = [...new Set(input.groupIds)];
  const step = passageStep(input, countTeams(input, groupIds));
  const wall = parisWall(startMs);
  const rng = createRng(input.seed);
  const forbidden = new Set(priorOpponents.map(([a, b]) => pairKey(a, b)));
  const matches: PlannedMatch[] = [];
  let offsetMinutes = 0;

  for (const groupId of groupIds) {
    const ids = input.teams
      .filter((t) => t.groupId === groupId)
      .map((t) => t.id);
    if (ids.length === 0) continue;
    const make = (teams: PlannedTeam[]): PlannedMatch => ({
      phase: "rupture",
      breakIndex,
      workshopId,
      groupId,
      teams,
    });

    if (format === "together") {
      matches.push(make(toTeams(ids)));
    } else if (format === "duels") {
      const order = shuffle(rng, [...ids]);
      const groups = groupAvoiding(order, forbidden) ?? groupInOrder(order);
      for (const g of groups) matches.push(make(toTeams(g)));
    } else {
      const order = shuffle(rng, [...ids]);
      const base = offsetMinutes;
      matches.push(
        make(
          toTeams(order, (i) =>
            toParisIso(wall.date, wall.minutes + base + i * step),
          ),
        ),
      );
      offsetMinutes += order.length * step;
    }
  }
  return matches;
}

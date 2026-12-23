import type { StandingRow } from "@/domain/ranking/standings";
import type { Stage } from "./bracket";

export type FinalMatchView = {
  index: number;
  /** Tour de la rencontre (`PlannedFinal.round`) : regroupe les éliminés d'un même tour. */
  round: number;
  stage: Stage;
  places: [number, number] | null;
  teamA: string | null;
  teamB: string | null;
  winner: string | null;
  done: boolean;
  /** Poule : points de classement de la rencontre pour chaque équipe. */
  poolPoints?: { a: number; b: number };
};

export type Placement = { teamId: string; place: number; tied: boolean };

function poolPlacements(matches: FinalMatchView[], seedOf: Map<string, number>): Placement[] {
  const points = new Map<string, number>();
  for (const m of matches) {
    if (!m.teamA || !m.teamB) continue;
    points.set(m.teamA, (points.get(m.teamA) ?? 0) + (m.poolPoints?.a ?? 0));
    points.set(m.teamB, (points.get(m.teamB) ?? 0) + (m.poolPoints?.b ?? 0));
  }
  const seed = (id: string) => seedOf.get(id) ?? Number.MAX_SAFE_INTEGER;
  return [...points.keys()]
    .sort((x, y) => points.get(y)! - points.get(x)! || seed(x) - seed(y))
    .map((teamId, i) => ({ teamId, place: i + 1, tied: false }));
}

/**
 * Places décidées par la phase finale, ou null tant qu'une rencontre n'est pas terminée.
 * Les perdants d'un même tour sans rencontre de place partagent la première place libre de
 * ce tour (`tied`), affichés par ordre de tête de série. `qualifiedSeeds[i]` = équipe de la tête de série i+1 ;
 * une équipe sans rencontre garde la place de sa tête de série (classement pour tous, effectif impair).
 */
export function finalPlacements(matches: FinalMatchView[], qualifiedSeeds: string[]): Placement[] | null {
  if (matches.some((m) => !m.done)) return null;
  const seedOf = new Map(qualifiedSeeds.map((id, i) => [id, i + 1]));
  const seed = (id: string) => seedOf.get(id) ?? Number.MAX_SAFE_INTEGER;

  const ordered = [...matches].sort((a, b) => a.index - b.index);
  const pool = ordered.filter((m) => m.stage === "pool");
  if (pool.length > 0) return poolPlacements(pool, seedOf);
  if (ordered.some((m) => m.winner === null)) return null;

  const explicit = new Map<string, number>();
  const lastMatch = new Map<string, FinalMatchView>();
  for (const m of ordered) {
    for (const t of [m.teamA, m.teamB]) if (t) lastMatch.set(t, m);
    if (!m.places || !m.teamA || !m.teamB) continue;
    const loser = m.winner === m.teamA ? m.teamB : m.teamA;
    explicit.set(m.winner!, m.places[0]);
    explicit.set(loser, m.places[1]);
  }

  // Éliminés sans place : dernière rencontre perdue, regroupés par (famille, tour).
  const groups = new Map<string, { stage: Stage; round: number; teams: string[] }>();
  for (const [team, m] of lastMatch) {
    if (explicit.has(team) || m.winner === team) continue;
    const key = `${m.stage === "placement" ? 1 : 0}:${m.round}`;
    const g = groups.get(key) ?? { stage: m.stage, round: m.round, teams: [] };
    g.teams.push(team);
    groups.set(key, g);
  }

  const taken = new Set(explicit.values());
  const out: Placement[] = [...explicit].map(([teamId, place]) => ({
    teamId,
    place,
    tied: false,
  }));
  const family = (g: { stage: Stage }) => (g.stage === "placement" ? 1 : 0);
  const sortedGroups = [...groups.values()].sort((x, y) => family(x) - family(y) || y.round - x.round);
  let cursor = 1;
  const firstFree = () => {
    while (taken.has(cursor)) cursor++;
    return cursor;
  };
  for (const g of sortedGroups) {
    const place = firstFree();
    for (const teamId of g.teams) out.push({ teamId, place, tied: g.teams.length > 1 });
    cursor = place + g.teams.length;
  }

  // Équipes sans aucune rencontre : place de leur tête de série.
  const placed = new Set(out.map((p) => p.teamId));
  for (const teamId of qualifiedSeeds) {
    if (!placed.has(teamId)) out.push({ teamId, place: seed(teamId), tied: false });
  }
  return out.sort((x, y) => x.place - y.place || seed(x.teamId) - seed(y.teamId));
}

export type FinalStandingRow = StandingRow & {
  finalPlace: number;
  tied: boolean;
};

/**
 * Classement final d'une catégorie : équipes placées par la phase finale d'abord (ordre des places,
 * puis rang préliminaire), puis les autres équipes dans l'ordre préliminaire avec les places suivantes
 * (ex æquo préliminaires conservés). `placements` null : classement préliminaire.
 */
export function finalStandings(prelim: StandingRow[], placements: Placement[] | null): FinalStandingRow[] {
  const withTies = (rows: StandingRow[], offset: number): FinalStandingRow[] => {
    const out: FinalStandingRow[] = [];
    rows.forEach((row, i) => {
      const prev = out[i - 1];
      const finalPlace = prev && prev.rank === row.rank ? prev.finalPlace : offset + i + 1;
      out.push({ ...row, finalPlace, tied: false });
    });
    return out.map((r) => ({
      ...r,
      tied: out.filter((o) => o.finalPlace === r.finalPlace).length > 1,
    }));
  };
  if (!placements) return withTies(prelim, 0);

  const byId = new Map(prelim.map((r, i) => [r.teamId, { row: r, i }]));
  const placed: FinalStandingRow[] = placements
    .filter((p) => byId.has(p.teamId))
    .sort((x, y) => x.place - y.place || byId.get(x.teamId)!.i - byId.get(y.teamId)!.i)
    .map((p) => ({
      ...byId.get(p.teamId)!.row,
      finalPlace: p.place,
      tied: p.tied,
    }));
  const placedIds = new Set(placed.map((r) => r.teamId));
  const rest = withTies(
    prelim.filter((r) => !placedIds.has(r.teamId)),
    placed.length,
  );
  return [...placed, ...rest];
}

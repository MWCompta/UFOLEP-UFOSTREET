import type { StandingRow, TieBreaker } from "@/domain/ranking/standings";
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
  /** Score cumulé de la rencontre (départage de la poule : différence, marqués). */
  score?: { a: number; b: number };
};

export type Placement = { teamId: string; place: number; tied: boolean };

/**
 * Poule : points, puis les critères du tournoi qui ont un sens dans la poule (différence, marqués,
 * victoires, confrontations directes entre les équipes à égalité), enfin la tête de série.
 */
function poolPlacements(
  matches: FinalMatchView[],
  rankOf: (teamId: string) => number,
  tieBreakers: TieBreaker[],
): Placement[] {
  type Tally = { id: string; points: number; gf: number; ga: number; wins: number };
  const tallies = new Map<string, Tally>();
  const tally = (id: string) => {
    let t = tallies.get(id);
    if (!t) tallies.set(id, (t = { id, points: 0, gf: 0, ga: 0, wins: 0 }));
    return t;
  };
  for (const m of matches) {
    if (!m.teamA || !m.teamB) continue;
    const [a, b] = [tally(m.teamA), tally(m.teamB)];
    a.points += m.poolPoints?.a ?? 0;
    b.points += m.poolPoints?.b ?? 0;
    a.gf += m.score?.a ?? 0;
    a.ga += m.score?.b ?? 0;
    b.gf += m.score?.b ?? 0;
    b.ga += m.score?.a ?? 0;
    if (m.winner === m.teamA) a.wins++;
    else if (m.winner === m.teamB) b.wins++;
  }
  const seed = rankOf;

  const value = (c: TieBreaker, group: Tally[]): Map<string, number> | null => {
    const by = (f: (t: Tally) => number) => new Map(group.map((t) => [t.id, f(t)]));
    switch (c) {
      case "goal_difference":
        return by((t) => t.gf - t.ga);
      case "goals_for":
        return by((t) => t.gf);
      case "wins":
        return by((t) => t.wins);
      case "head_to_head": {
        const ids = new Set(group.map((t) => t.id));
        const mini = new Map(group.map((t) => [t.id, 0]));
        for (const m of matches) {
          if (!m.teamA || !m.teamB || !ids.has(m.teamA) || !ids.has(m.teamB)) continue;
          mini.set(m.teamA, mini.get(m.teamA)! + (m.poolPoints?.a ?? 0));
          mini.set(m.teamB, mini.get(m.teamB)! + (m.poolPoints?.b ?? 0));
        }
        return mini;
      }
      default:
        return null; // points (déjà premier), classic_points, draw : sans objet dans la poule
    }
  };

  const split = (group: Tally[], criteria: TieBreaker[]): Tally[] => {
    if (group.length <= 1) return group;
    if (criteria.length === 0) return [...group].sort((x, y) => seed(x.id) - seed(y.id));
    const [c, ...rest] = criteria;
    const v = value(c, group);
    if (!v) return split(group, rest);
    const sorted = [...group].sort((x, y) => v.get(y.id)! - v.get(x.id)!);
    const out: Tally[] = [];
    for (let i = 0; i < sorted.length; ) {
      let k = i;
      while (k < sorted.length && v.get(sorted[k].id) === v.get(sorted[i].id)) k++;
      out.push(...split(sorted.slice(i, k), rest));
      i = k;
    }
    return out;
  };

  const byPoints = [...tallies.values()].sort((x, y) => y.points - x.points);
  const ordered: Tally[] = [];
  for (let i = 0; i < byPoints.length; ) {
    let k = i;
    while (k < byPoints.length && byPoints[k].points === byPoints[i].points) k++;
    ordered.push(...split(byPoints.slice(i, k), tieBreakers));
    i = k;
  }
  return ordered.map((t, i) => ({ teamId: t.id, place: i + 1, tied: false }));
}

/**
 * Places décidées par la phase finale, ou null tant qu'une rencontre n'est pas terminée.
 * Les perdants d'un même tour sans rencontre de place partagent la première place libre de
 * ce tour (`tied`), affichés par ordre de rang préliminaire. `qualifiedSeeds[i]` = équipe de la tête de série i+1 ;
 * `tieBreakers` (ordre du tournoi) départage la poule ; `prelimRank` (équipe → rang préliminaire) sert aux
 * égalités d'affichage et au dernier recours de la poule (par défaut : ordre des têtes de série, qui n'est
 * le rang préliminaire que pour des appariements « selon le classement »). Une équipe sans rencontre garde la place de sa tête de série (classement pour tous, effectif impair).
 */
export function finalPlacements(
  matches: FinalMatchView[],
  qualifiedSeeds: string[],
  tieBreakers: TieBreaker[] = [],
  prelimRank?: Record<string, number>,
): Placement[] | null {
  if (matches.some((m) => !m.done)) return null;
  const seedOf = new Map(qualifiedSeeds.map((id, i) => [id, i + 1]));
  const seed = (id: string) => seedOf.get(id) ?? Number.MAX_SAFE_INTEGER;
  const rank = (id: string) => prelimRank?.[id] ?? seed(id);

  const ordered = [...matches].sort((a, b) => a.index - b.index);
  const pool = ordered.filter((m) => m.stage === "pool");
  if (pool.length > 0) return poolPlacements(pool, rank, tieBreakers);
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
  return out.sort((x, y) => x.place - y.place || rank(x.teamId) - rank(y.teamId));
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

import { groupOf, type PlayGroup } from "@/domain/schedule/groups";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import type { TeamPoints } from "@/domain/scoring/match-points";
import { UFOSTREET_DEFAULT_RULES, type ScoringRule } from "@/domain/scoring/rules";
import type { TIE_BREAKERS } from "@/domain/tournament/settings";

export type TieBreaker = (typeof TIE_BREAKERS)[number];

/** Points d'un tour de repos : la victoire du barème duel par défaut (spec § 6.6). */
export const REST_POINTS = (UFOSTREET_DEFAULT_RULES.versus as Extract<ScoringRule, { type: "versus" }>).win;

/** Résultat saisi d'une rencontre (rotation ou rupture), points déjà calculés par `computeMatchPoints`. */
export type ResultRow = {
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  workshopId: string;
  /** Groupe de rencontre (la catégorie elle-même pour un groupe seul). */
  groupId: string;
  teams: TeamPoints[];
};

type Snap = PublishedSnapshot;

/**
 * Ce que le classement lit de l'instantané publié : `PublishedSnapshot` le
 * satisfait ; les pages publiques n'envoient au navigateur que ce sous-ensemble.
 */
export type StandingsSnapshot = {
  days: Pick<Snap["days"][number], "dayIndex" | "categoryIds">[];
  /** `start` (début prévu) : sert à décaler la fin du tour du retard du jour (`shiftSnapshot`). */
  rounds: (Pick<Snap["rounds"][number], "round" | "dayIndex" | "end"> & { start?: string })[];
  matches: (Pick<Snap["matches"][number], "phase" | "round" | "groupId"> & {
    teams: Pick<Snap["matches"][number]["teams"][number], "teamId">[];
  })[];
  teams: Snap["teams"];
  categories: Snap["categories"];
};

export type StandingInput = {
  snapshot: StandingsSnapshot;
  results: ResultRow[];
  /** 11 Story : points par équipe (compte dans les points, pas dans les rencontres ni en V/N/D). */
  story: { teamId: string; points: number }[];
  /** Bonus qualificatifs (`teams.bonus_points`) par équipe : s'ajoutent aux points. */
  bonus?: Record<string, number>;
  /** Équipes retenues au classement ; une équipe absente de cet objet (retirée, liste d'attente) n'y figure pas. */
  teamStatus: Record<string, "confirmed" | "present" | "forfeit">;
  /** `teams.forfeit_at` (ISO) des équipes forfait. */
  forfeitSince: Record<string, string>;
  /** Tirage au sort enregistré par groupe : identifiants d'équipes dans l'ordre tiré. */
  draws: Record<string, string[]>;
  /** Ateliers de la famille « Classique » (critère `classic_points`). */
  classicWorkshopIds: string[];
  /** Ateliers fermés : leurs résultats (déjà saisis compris) sont neutralisés ; le repos n'est pas touché. */
  closedWorkshopIds?: string[];
  tieBreakers: TieBreaker[];
  restPoints: number;
  now: Date;
};

export type StandingRow = {
  rank: number;
  teamId: string;
  number: number | null;
  name: string;
  /** Catégorie de l'équipe (badge, filtre) ; le tableau est celui de son groupe. */
  categoryId: string;
  points: number;
  /** Part des points venant du bonus qualificatif (déjà comprise dans `points`). */
  bonus: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalDiff: number;
  goalsFor: number;
  forfeit: boolean;
};

export type RestSlot = { teamId: string; round: number; dayIndex: number; end: string };

/**
 * Tours de repos (spec § 6.12.5) : pour chaque tour de rotation, chaque équipe
 * du planning dont la catégorie joue ce jour-là (`days[].categoryIds` null ou
 * la contenant) et dont le groupe de rencontre a au moins une rencontre de
 * rotation à ce tour, mais qui n'a elle-même aucune rencontre à ce tour (dans
 * un groupe fusionné, même si sa catégorie seule n'aurait pas joué). Les
 * ruptures ne donnent jamais de
 * repos. Une équipe ajoutée en cours de tournoi (`fromRound`) n'a aucun repos
 * avant son premier tour, ni une équipe partie puis revenue pendant son
 * absence (`absentRounds`). Le statut des équipes (forfait…) est appliqué par
 * `computeStandings`.
 * Tri : tour, puis ordre des équipes du planning.
 */
export function restSlots(snapshot: StandingsSnapshot): RestSlot[] {
  const dayCategories = new Map(snapshot.days.map((d) => [d.dayIndex, d.categoryIds]));
  const groupOfCategory = categoryGroups(snapshot);
  const slots: RestSlot[] = [];
  for (const r of [...snapshot.rounds].sort((a, b) => a.round - b.round)) {
    const allowed = dayCategories.get(r.dayIndex);
    const matches = snapshot.matches.filter((m) => m.phase === "rotation" && m.round === r.round);
    const playingGroups = new Set(matches.map((m) => m.groupId));
    const playingTeams = new Set(matches.flatMap((m) => m.teams.map((t) => t.teamId)));
    for (const t of snapshot.teams) {
      if (!playingGroups.has(groupOfCategory(t.categoryId))) continue;
      if (allowed && !allowed.includes(t.categoryId)) continue;
      if (playingTeams.has(t.teamId)) continue;
      if (t.fromRound !== undefined && r.round < t.fromRound) continue;
      if (t.absentRounds?.some(([from, to]) => r.round >= from && (to === null || r.round < to))) continue;
      slots.push({ teamId: t.teamId, round: r.round, dayIndex: r.dayIndex, end: r.end });
    }
  }
  return slots;
}

/** Groupe de chaque catégorie de l'instantané (la catégorie elle-même à défaut). */
function categoryGroups(snapshot: StandingsSnapshot): (categoryId: string) => string {
  const groups = new Map(snapshot.categories.map((c) => [c.id, c.groupId]));
  return (categoryId) => groups.get(categoryId) ?? categoryId;
}

type Tally = {
  teamId: string;
  number: number | null;
  name: string;
  categoryId: string;
  points: number;
  bonus: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  classicPoints: number;
  forfeit: boolean;
};

/**
 * Classement en direct par groupe de rencontre (spec § 6.5, § 6.12), indexé par
 * identifiant de groupe (celui de la catégorie pour un groupe seul) ; exécuté dans le
 * navigateur des visiteurs à chaque rafraîchissement.
 *
 * - Équipes : celles du planning publié dont `teamStatus` est défini
 *   (confirmée, présente, forfait) ; une équipe forfait reste classée selon
 *   ses points, avec `forfeit: true`.
 * - Points : rencontres saisies (rotation et ruptures) + 11 Story + bonus + repos.
 * - Jouées : nombre de rencontres saisies de l'équipe (forfait compris).
 *   V/N/D d'après `outcome` (« none » : jouée, aucune colonne) ; forfait = défaite.
 * - Différence et marqués : duels à score chiffré seulement (`goalsFor` non null).
 * - Repos : `restPoints` par créneau de `restSlots` terminé (`end ≤ now`) ;
 *   pour une équipe forfait, seulement les créneaux terminés au plus tard à
 *   `forfeitSince` (aucun si l'heure du forfait est inconnue).
 * - Départage : critères de `tieBreakers` dans l'ordre (les points d'abord
 *   s'ils n'y figurent pas). Égalité persistante : même rang (1, 1, 3…),
 *   affichage par numéro d'équipe croissant.
 */
export function computeStandings(input: StandingInput): Record<string, StandingRow[]> {
  const { snapshot, now } = input;
  const closed = new Set(input.closedWorkshopIds ?? []);
  const results = closed.size ? input.results.filter((r) => !closed.has(r.workshopId)) : input.results;
  const tallies = new Map<string, Tally>();
  for (const t of snapshot.teams) {
    const status = input.teamStatus[t.teamId];
    if (!status) continue;
    tallies.set(t.teamId, {
      teamId: t.teamId,
      number: t.number,
      name: t.name,
      categoryId: t.categoryId,
      points: input.bonus?.[t.teamId] ?? 0,
      bonus: input.bonus?.[t.teamId] ?? 0,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      classicPoints: 0,
      forfeit: status === "forfeit",
    });
  }

  const classic = new Set(input.classicWorkshopIds);
  for (const r of results) {
    for (const tp of r.teams) {
      const t = tallies.get(tp.teamId);
      if (!t) continue;
      t.points += tp.points;
      t.played += 1;
      if (tp.forfeit || tp.outcome === "loss") t.losses += 1;
      else if (tp.outcome === "win") t.wins += 1;
      else if (tp.outcome === "draw") t.draws += 1;
      if (tp.goalsFor !== null && tp.goalsAgainst !== null) {
        t.goalsFor += tp.goalsFor;
        t.goalsAgainst += tp.goalsAgainst;
      }
      if (r.phase === "rotation" && classic.has(r.workshopId)) t.classicPoints += tp.points;
    }
  }

  for (const s of input.story) {
    const t = tallies.get(s.teamId);
    if (t) t.points += s.points;
  }

  const nowMs = now.getTime();
  for (const slot of restSlots(snapshot)) {
    const t = tallies.get(slot.teamId);
    if (!t) continue;
    const end = Date.parse(slot.end);
    if (end > nowMs) continue;
    if (t.forfeit) {
      const since = input.forfeitSince[t.teamId];
      if (!since || end > Date.parse(since)) continue;
    }
    t.points += input.restPoints;
  }

  const criteria: TieBreaker[] = input.tieBreakers.includes("points")
    ? input.tieBreakers
    : ["points", ...input.tieBreakers];

  const groupOfCategory = categoryGroups(snapshot);
  const byGroup: Record<string, Tally[]> = {};
  for (const c of snapshot.categories) byGroup[c.groupId] = [];
  for (const t of tallies.values()) (byGroup[groupOfCategory(t.categoryId)] ??= []).push(t);

  const out: Record<string, StandingRow[]> = {};
  for (const [groupId, teams] of Object.entries(byGroup)) {
    const ctx: Ctx = { results, draw: input.draws[groupId] ?? [] };
    const groups = split(teams, criteria, ctx);
    const rows: StandingRow[] = [];
    for (const g of groups) {
      const rank = rows.length + 1;
      for (const t of [...g].sort(byNumber)) {
        rows.push({
          rank,
          teamId: t.teamId,
          number: t.number,
          name: t.name,
          categoryId: t.categoryId,
          points: t.points,
          bonus: t.bonus,
          played: t.played,
          wins: t.wins,
          draws: t.draws,
          losses: t.losses,
          goalDiff: t.goalsFor - t.goalsAgainst,
          goalsFor: t.goalsFor,
          forfeit: t.forfeit,
        });
      }
    }
    out[groupId] = rows;
  }
  return out;
}

/**
 * Lignes d'une catégorie dans le classement de son groupe : points inchangés,
 * rangs renumérotés dans la catégorie (1, 2…) ; des ex æquo du groupe restent
 * ex æquo (1, 1, 3…).
 */
export function filterByCategory(rows: StandingRow[], categoryId: string): StandingRow[] {
  const out: StandingRow[] = [];
  let groupRank: number | null = null;
  for (const r of rows) {
    if (r.categoryId !== categoryId) continue;
    const rank = r.rank === groupRank ? out[out.length - 1].rank : out.length + 1;
    groupRank = r.rank;
    out.push({ ...r, rank });
  }
  return out;
}

/**
 * Classement d'une unité de qualification : celui du groupe si l'unité est un
 * groupe (fusionné jusqu'à la fin), sinon celui du groupe de la catégorie
 * filtré sur elle (`filterByCategory`).
 */
export function qualificationRanking(
  standings: Record<string, StandingRow[]>,
  groups: PlayGroup[],
  unitId: string,
): StandingRow[] {
  if (groups.some((g) => g.id === unitId)) return standings[unitId] ?? [];
  return filterByCategory(standings[groupOf(groups, unitId)] ?? [], unitId);
}

type Ctx = { results: ResultRow[]; draw: string[] };

function byNumber(a: Tally, b: Tally): number {
  if (a.number !== b.number) {
    if (a.number === null) return 1;
    if (b.number === null) return -1;
    return a.number - b.number;
  }
  return a.name.localeCompare(b.name, "fr") || (a.teamId < b.teamId ? -1 : a.teamId > b.teamId ? 1 : 0);
}

/**
 * Valeur de chaque équipe du groupe à égalité pour un critère (plus grand =
 * mieux), ou null si le critère ne départage pas ce groupe.
 */
function criterionValues(c: TieBreaker, group: Tally[], ctx: Ctx): Map<string, number> | null {
  const values = (f: (t: Tally) => number) => new Map(group.map((t) => [t.teamId, f(t)]));
  switch (c) {
    case "points":
      return values((t) => t.points);
    case "goal_difference":
      return values((t) => t.goalsFor - t.goalsAgainst);
    case "goals_for":
      return values((t) => t.goalsFor);
    case "wins":
      return values((t) => t.wins);
    case "classic_points":
      return values((t) => t.classicPoints);
    case "draw": {
      // Tirées : dans l'ordre du tirage ; absentes du tirage : à égalité entre elles, après les tirées.
      const index = new Map(ctx.draw.map((id, i) => [id, i]));
      return values((t) => {
        const i = index.get(t.teamId);
        return i === undefined ? Number.NEGATIVE_INFINITY : -i;
      });
    }
    case "head_to_head":
      return headToHead(group, ctx.results);
  }
}

/**
 * Mini-classement des rencontres (tous barèmes, points de classement) réunissant
 * au moins deux équipes du groupe ; null si deux équipes du groupe ne se sont
 * jamais rencontrées.
 */
function headToHead(group: Tally[], results: ResultRow[]): Map<string, number> | null {
  const ids = new Set(group.map((t) => t.teamId));
  const mini = new Map(group.map((t) => [t.teamId, 0]));
  const met = new Set<string>();
  for (const r of results) {
    const inGroup = r.teams.filter((tp) => ids.has(tp.teamId));
    if (inGroup.length < 2) continue;
    for (const tp of inGroup) mini.set(tp.teamId, mini.get(tp.teamId)! + tp.points);
    for (const a of inGroup) for (const b of inGroup) if (a.teamId < b.teamId) met.add(`${a.teamId}|${b.teamId}`);
  }
  const n = group.length;
  if (met.size < (n * (n - 1)) / 2) return null;
  return mini;
}

/** Découpe un groupe en sous-groupes ordonnés (du meilleur au moins bon), critère par critère. */
function split(group: Tally[], criteria: TieBreaker[], ctx: Ctx): Tally[][] {
  if (group.length <= 1 || criteria.length === 0) return group.length ? [group] : [];
  const [c, ...rest] = criteria;
  const values = criterionValues(c, group, ctx);
  if (!values) return split(group, rest, ctx);
  // Comparaison explicite : -Infinity - -Infinity donnerait NaN.
  const sorted = [...group].sort((a, b) => {
    const [va, vb] = [values.get(a.teamId)!, values.get(b.teamId)!];
    return va === vb ? 0 : va > vb ? -1 : 1;
  });
  const out: Tally[][] = [];
  let current: Tally[] = [];
  for (const t of sorted) {
    if (current.length && values.get(current[0].teamId) !== values.get(t.teamId)) {
      out.push(...split(current, rest, ctx));
      current = [];
    }
    current.push(t);
  }
  out.push(...split(current, rest, ctx));
  return out;
}

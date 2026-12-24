/**
 * Statistiques sportives d'un tournoi (spec module 6b § 6.3, § 6.7) : par équipe (classement, V/N/D,
 * buts, plus large victoire, série de victoires, rupture, 11 Story, parcours en phase finale, radar
 * par famille d'ateliers), évolution du rang tour après tour par groupe de rencontre, chiffres par
 * atelier et faits marquants par groupe. Fonction pure, calculée dans le navigateur à partir des
 * lectures publiques de la clôture (6a) et des familles d'ateliers ; aucune donnée personnelle.
 *
 * Rencontre jouée (radar, points par famille, chiffres par atelier) : résultat saisi sans équipe
 * forfait ; une rencontre gagnée ou perdue par forfait n'en est pas une. Radar : un axe par famille
 * ayant au moins une rencontre au planning publié (une famille sans rencontre, comme 11 Story, n'a
 * pas d'axe). Une règle d'atelier illisible (refusée par le barème) est inconnue : l'atelier ne
 * compte pas dans le radar.
 */
import { computeStandings, REST_POINTS, type StandingRow, type StandingsSnapshot } from "@/domain/ranking/standings";
import { scoringRuleSchema, type ScoringRule } from "@/domain/scoring/rules";
import type { Closure, ClosureInput, ClosureRow, ClosureSnapshot } from "@/lib/closure/results";
import type { PublicFinals } from "@/lib/finals/schemas";
import { shiftStandingsSnapshot, standingsSnapshot } from "@/lib/results/public-standings";
import type { PublicResults } from "@/lib/results/schemas";
import { standingsGroups, type StandingsGroup } from "@/lib/results/standings-tables";
import type { WorkshopFamily } from "./schemas";

export type SportInput = {
  closure: Closure;
  snapshot: ClosureSnapshot;
  results: PublicResults;
  finals: PublicFinals | null;
  families: WorkshopFamily[];
  /** Heure du calcul : `CLOSED_NOW` pour un tournoi terminé ou archivé, sinon l'heure du navigateur. */
  now: Date;
  /** Déroulé en direct (`public_live`), comme la clôture : retards (fins de tours) et ateliers fermés. */
  live?: ClosureInput["live"];
};

/** Part des points obtenus sur le maximum possible, de 0 à 1 ; null si aucune rencontre jouée. */
export type RadarAxis = {
  familyId: string;
  label: string;
  value: number | null;
};

export type TeamSport = {
  teamId: string;
  name: string;
  categoryId: string;
  /** Groupe de rencontre (la catégorie elle-même pour un groupe seul). */
  groupId: string;
  /** Place au classement de clôture de son unité (phase finale terminée, sinon préliminaire). */
  rank: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  /** Plus grand écart d'un duel gagné (rencontres préliminaires à score) ; null sans victoire. */
  biggestWin: number | null;
  /** Plus longue suite de victoires consécutives (rencontres préliminaires, dans l'ordre du déroulé). */
  longestWinStreak: number;
  /** Points obtenus en rupture. */
  ruptures: number;
  /** Points 11 Story. */
  story: number;
  /** « Demi-finale : victoire → Finale : défaite » ; null sans phase finale. */
  finalsPath: string | null;
  /** Points obtenus par famille (bruts : double point compris), mêmes familles que le radar. */
  familyPoints: FamilyPoints[];
  radar: RadarAxis[];
};

export type FamilyPoints = { familyId: string; label: string; points: number };

export type RankStep = {
  round: number;
  ranks: { teamId: string; rank: number }[];
};

export type WorkshopSport = {
  workshopId: string;
  label: string;
  familyLabel: string;
  played: number;
  /** Score moyen d'une équipe (ateliers à score chiffré, forfaits exclus). */
  averageScore: number | null;
  /** Part des duels à égalité (règle duel seulement). */
  drawShare: number | null;
  /** Part des équipes ayant réussi (coopération, contrat). */
  successRate: number | null;
  /** Écart moyen des duels à score. */
  averageGap: number | null;
};

export type GroupHighlights = {
  groupId: string;
  label: string;
  bestAttack: { teamId: string; goalsFor: number } | null;
  bestDefense: { teamId: string; goalsAgainst: number } | null;
  biggestWin: {
    teamIds: [string, string];
    gap: number;
    workshop: string;
  } | null;
};

export type SportStats = {
  teams: TeamSport[];
  rankEvolution: { groupId: string; label: string; steps: RankStep[] }[];
  workshops: WorkshopSport[];
  /** Atelier « le plus disputé » : plus petit écart moyen (ateliers joués) ; null si aucun. */
  closestWorkshopId: string | null;
  highlights: GroupHighlights[];
};

type Result = PublicResults["results"][number];
type Entry = Result["teams"][number];

/**
 * Points du meilleur résultat possible d'une rencontre selon la règle (gagnant en duel, 1re place,
 * contrat réussi, coopération réussie), sans le doublement des points.
 */
export function maxMatchPoints(rule: ScoringRule): number {
  switch (rule.type) {
    case "versus":
      return Math.max(rule.win, rule.draw, rule.loss);
    case "cooperation":
      return Math.max(rule.success, rule.failure);
    case "winners":
      return Math.max(rule.winner, rule.other);
    case "ranking":
      return Math.max(...rule.places, rule.others);
    case "contract":
      return Math.max(rule.fulfilled, rule.failed);
  }
}

type Played = { r: Result; slot: number };
type Standings = Record<string, StandingRow[]>;

/** Ce que partagent les calculs : rencontres saisies dans l'ordre du déroulé, familles, règles, classements. */
type Ctx = {
  input: SportInput;
  /** Résultats saisis hors ateliers fermés, dans l'ordre du déroulé (tour ou bloc, puis ordre de lecture). */
  played: Played[];
  familyOf: Map<string, WorkshopFamily>;
  /** Règles lisibles par atelier (une règle illisible est absente). */
  ruleOf: Map<string, ScoringRule>;
  axes: WorkshopFamily[];
  shifted: StandingsSnapshot;
  standingsOf: (rs: Result[], at: Date, story: PublicResults["story"]) => Standings;
};

/** Points d'une équipe sans le doublement (le double point ne vaut qu'en cas de victoire). */
function undoubled(e: Entry): number {
  return e.card === "double_point" && !e.forfeit && e.outcome === "win" ? e.points / 2 : e.points;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Rencontre jouée : aucune équipe forfait. */
const isPlayed = (r: Result) => r.teams.every((t) => !t.forfeit);

/** Duel joué à score chiffré (deux équipes, aucun forfait). */
function scoredDuel(r: Result): [Entry, Entry] | null {
  if (r.teams.length !== 2 || !isPlayed(r)) return null;
  const [a, b] = r.teams;
  return a.score === null || b.score === null ? null : [a, b];
}

/** Gagnante et perdante d'un duel à score, avec l'écart ; null pour une égalité. */
function duelWin(r: Result): { winner: string; loser: string; gap: number } | null {
  const duel = scoredDuel(r);
  if (!duel) return null;
  const [a, b] = duel;
  if (a.score === b.score) return null;
  const [w, l] = a.score! > b.score! ? [a, b] : [b, a];
  return { winner: w.teamId, loser: l.teamId, gap: w.score! - l.score! };
}

/** Règles lisibles par atelier ; les illisibles sont signalées une fois. */
function readableRules(families: WorkshopFamily[]): Map<string, ScoringRule> {
  const rules = new Map<string, ScoringRule>();
  const unreadable: string[] = [];
  for (const f of families) {
    const r = scoringRuleSchema.safeParse(f.rule);
    if (r.success) rules.set(f.workshopId, r.data);
    else unreadable.push(f.workshopId);
  }
  if (unreadable.length) console.error("public_workshop_families : règle illisible", unreadable.join(", "));
  return rules;
}

function context(input: SportInput): Ctx {
  const { snapshot, results, families } = input;
  const closed = new Set(input.live?.closedWorkshopIds ?? []);
  const familyOf = new Map(families.map((f) => [f.workshopId, f]));
  const slotOf = (r: Result) =>
    snapshot.timeline.findIndex((e) =>
      r.phase === "rotation"
        ? e.kind === "round" && e.round === r.round
        : e.kind !== "round" && e.breakIndex === r.breakIndex,
    );
  const played = results.results
    .filter((r) => !closed.has(r.workshopId))
    .map((r, order) => ({ r, order, slot: slotOf(r) }))
    .sort((a, b) => (a.slot < 0 ? Infinity : a.slot) - (b.slot < 0 ? Infinity : b.slot) || a.order - b.order)
    .map(({ r, slot }) => ({ r, slot }));

  // Familles ayant au moins une rencontre au planning publié, dans l'ordre des familles.
  const present = new Map<string, WorkshopFamily>();
  for (const m of snapshot.matches) {
    const f = familyOf.get(m.workshopId);
    if (f && !present.has(f.familyId)) present.set(f.familyId, f);
  }
  const axes = [...present.values()].sort(
    (a, b) => a.familyOrder - b.familyOrder || a.familyLabel.localeCompare(b.familyLabel, "fr"),
  );

  const base = standingsSnapshot(snapshot);
  const shifted = input.live ? shiftStandingsSnapshot(base, input.live.delays) : base;
  const standingsOf = (rs: Result[], at: Date, story: PublicResults["story"]) =>
    computeStandings({
      snapshot: shifted,
      results: rs,
      story,
      teamStatus: results.teamStatus,
      forfeitSince: results.forfeitSince,
      draws: results.draws,
      classicWorkshopIds: results.classicWorkshopIds,
      tieBreakers: results.tieBreakers,
      bonus: results.bonus,
      restPoints: REST_POINTS,
      now: at,
    });
  return { input, played, familyOf, ruleOf: readableRules(families), axes, shifted, standingsOf };
}

function teamSport(ctx: Ctx, row: ClosureRow): TeamSport {
  const { input, played, familyOf, ruleOf, axes } = ctx;
  const id = row.teamId;
  const mine = played.flatMap(({ r }) => {
    const e = r.teams.find((t) => t.teamId === id);
    return e ? [{ r, e }] : [];
  });
  let streak = 0;
  let longestWinStreak = 0;
  for (const { e } of mine) {
    streak = !e.forfeit && e.outcome === "win" ? streak + 1 : 0;
    longestWinStreak = Math.max(longestWinStreak, streak);
  }
  const wins = mine.flatMap(({ r }) => {
    const w = duelWin(r);
    return w && w.winner === id ? [w.gap] : [];
  });
  const ofFamily = (familyId: string) =>
    mine.filter(({ r }) => isPlayed(r) && familyOf.get(r.workshopId)?.familyId === familyId);
  const familyPoints = axes.map(
    (f): FamilyPoints => ({
      familyId: f.familyId,
      label: f.familyLabel,
      points: ofFamily(f.familyId).reduce((s, { e }) => s + e.points, 0),
    }),
  );
  const radar = axes.map((f): RadarAxis => {
    let got = 0;
    let max = 0;
    for (const { r, e } of ofFamily(f.familyId)) {
      const rule = ruleOf.get(r.workshopId);
      if (!rule) continue;
      got += undoubled(e);
      max += maxMatchPoints(rule);
    }
    return { familyId: f.familyId, label: f.familyLabel, value: max > 0 ? Math.min(1, got / max) : null };
  });
  const groupId = input.snapshot.categories.find((c) => c.id === row.categoryId)?.groupId ?? row.categoryId;
  return {
    teamId: id,
    name: row.name,
    categoryId: row.categoryId,
    groupId,
    rank: row.finalPlace ?? row.rank,
    points: row.points,
    wins: row.wins,
    draws: row.draws,
    losses: row.losses,
    goalsFor: row.goalsFor,
    goalsAgainst: row.goalsFor - row.goalDiff,
    biggestWin: wins.length ? Math.max(...wins) : null,
    longestWinStreak,
    ruptures: mine.filter(({ r }) => r.phase === "rupture").reduce((s, { e }) => s + e.points, 0),
    story: input.results.story.filter((s) => s.teamId === id).reduce((s, x) => s + x.points, 0),
    finalsPath: finalsPath(input.finals, id),
    familyPoints,
    radar,
  };
}

/**
 * Rang tour après tour d'un groupe : une étape par tour de rotation saisi du groupe ; classement des
 * résultats des tours ≤ r et des blocs qui les précèdent, à la fin (décalée du retard) du tour r.
 */
function rankEvolution(ctx: Ctx, groups: StandingsGroup[]): SportStats["rankEvolution"] {
  const { played, shifted, standingsOf, input } = ctx;
  const timeline = input.snapshot.timeline;
  const roundEnd = new Map(shifted.rounds.map((r) => [r.round, r.end]));
  const cache = new Map<number, Standings>();
  const at = (round: number) => {
    let s = cache.get(round);
    if (!s) {
      const limit = timeline.findIndex((e) => e.kind === "round" && e.round === round);
      const rs = played
        .filter(({ r, slot }) =>
          r.phase === "rotation" ? r.round !== null && r.round <= round : slot >= 0 && limit >= 0 && slot < limit,
        )
        .map((p) => p.r);
      const end = roundEnd.get(round);
      s = standingsOf(rs, end ? new Date(end) : input.now, []);
      cache.set(round, s);
    }
    return s;
  };
  return groups.map((g) => {
    const rounds = [
      ...new Set(
        played.flatMap(({ r }) => (r.phase === "rotation" && r.groupId === g.id && r.round !== null ? [r.round] : [])),
      ),
    ].sort((a, b) => a - b);
    return {
      groupId: g.id,
      label: g.label,
      steps: rounds.map((round) => ({
        round,
        ranks: (at(round)[g.id] ?? []).map((row) => ({ teamId: row.teamId, rank: row.rank })),
      })),
    };
  });
}

function workshopSport(ctx: Ctx, w: ClosureSnapshot["workshops"][number]): WorkshopSport {
  const rs = ctx.played.map((p) => p.r).filter((r) => r.workshopId === w.id && isPlayed(r));
  const rule = ctx.ruleOf.get(w.id);
  const duels = rs.flatMap((r) => {
    const d = scoredDuel(r);
    return d ? [d] : [];
  });
  const entries = rs.flatMap((r) => r.teams);
  const succeeds = rule?.type === "cooperation" || rule?.type === "contract";
  return {
    workshopId: w.id,
    label: w.label,
    familyLabel: ctx.familyOf.get(w.id)?.familyLabel ?? "",
    played: rs.length,
    averageScore: mean(entries.flatMap((t) => (t.score === null ? [] : [t.score]))),
    drawShare:
      rule?.type === "versus" && duels.length
        ? duels.filter(([a, b]) => a.score === b.score).length / duels.length
        : null,
    successRate: succeeds && entries.length ? entries.filter((e) => e.outcome === "win").length / entries.length : null,
    averageGap: mean(duels.map(([a, b]) => Math.abs(a.score! - b.score!))),
  };
}

/** Faits marquants d'un groupe : à égalité, la première équipe du classement du groupe. */
function groupHighlights(ctx: Ctx, g: StandingsGroup, rows: StandingRow[]): GroupHighlights {
  const workshopLabel = new Map(ctx.input.snapshot.workshops.map((w) => [w.id, w.label]));
  const order = new Map(rows.map((r, i) => [r.teamId, i]));
  const groupResults = ctx.played.filter((p) => p.r.groupId === g.id).map((p) => p.r);
  const scored = new Set(
    groupResults.flatMap((r) =>
      r.teams.filter((t) => t.goalsFor !== null && t.goalsAgainst !== null).map((t) => t.teamId),
    ),
  );
  let bestAttack: GroupHighlights["bestAttack"] = null;
  let bestDefense: GroupHighlights["bestDefense"] = null;
  for (const r of rows) {
    if (!scored.has(r.teamId)) continue;
    const against = r.goalsFor - r.goalDiff;
    if (!bestAttack || r.goalsFor > bestAttack.goalsFor) bestAttack = { teamId: r.teamId, goalsFor: r.goalsFor };
    if (!bestDefense || against < bestDefense.goalsAgainst) bestDefense = { teamId: r.teamId, goalsAgainst: against };
  }
  let biggestWin: GroupHighlights["biggestWin"] = null;
  let bestOrder = Infinity;
  for (const r of groupResults) {
    const w = duelWin(r);
    if (!w) continue;
    const o = order.get(w.winner) ?? Infinity;
    if (!biggestWin || w.gap > biggestWin.gap || (w.gap === biggestWin.gap && o < bestOrder)) {
      biggestWin = { teamIds: [w.winner, w.loser], gap: w.gap, workshop: workshopLabel.get(r.workshopId) ?? "" };
      bestOrder = o;
    }
  }
  return { groupId: g.id, label: g.label, bestAttack, bestDefense, biggestWin };
}

export function buildSportStats(input: SportInput): SportStats {
  const ctx = context(input);
  const groups = standingsGroups(input.snapshot.categories);

  const teams: TeamSport[] = [];
  const seen = new Set<string>();
  for (const unit of input.closure.units) {
    for (const row of unit.finalRows) {
      if (seen.has(row.teamId)) continue;
      seen.add(row.teamId);
      teams.push(teamSport(ctx, row));
    }
  }

  const workshops = input.snapshot.workshops.map((w) => workshopSport(ctx, w));
  let closestWorkshopId: string | null = null;
  let closestGap = Infinity;
  for (const w of workshops) {
    if (w.averageGap !== null && w.averageGap < closestGap) {
      closestGap = w.averageGap;
      closestWorkshopId = w.workshopId;
    }
  }

  const groupStandings = ctx.standingsOf(
    ctx.played.map((p) => p.r),
    input.now,
    input.results.story,
  );
  const highlights = groups.map((g) => groupHighlights(ctx, g, groupStandings[g.id] ?? []));

  return { teams, rankEvolution: rankEvolution(ctx, groups), workshops, closestWorkshopId, highlights };
}

/** Rencontres de phase finale de l'équipe (tours, puis ordre du tableau) : « Finale : victoire ». */
function finalsPath(finals: PublicFinals | null, teamId: string): string | null {
  const steps = (finals?.categories ?? []).flatMap((c) =>
    [...c.matches]
      .filter((m) => m.teamA === teamId || m.teamB === teamId)
      .sort((a, b) => a.round - b.round || a.idx - b.idx)
      .map((m) => {
        if (!m.done) return m.label;
        const outcome = m.winner === null ? "nul" : m.winner === teamId ? "victoire" : "défaite";
        return `${m.label} : ${outcome}`;
      }),
  );
  return steps.length ? steps.join(" → ") : null;
}

/**
 * Vue de la page publique « Statistiques » (spec module 6b § 6.2, § 6.3, § 6.6) : sélecteur d'équipe
 * pour le radar (trié par groupe puis rang, comparaison dans le même groupe), évolution du rang,
 * faits marquants, ateliers et participation agrégée. Fonction pure ; chaque champ est recopié
 * explicitement : aucune donnée de joueur·se ni total non public ne peut passer sur la page.
 */
import type { CategoryTag } from "@/lib/schedule/views";
import type { SportStatsFetch } from "./fetch";
import { publicParticipationSchema, type PublicParticipation } from "./schemas";
import type { FamilyPoints, RadarAxis, SportStats, TeamSport, WorkshopSport } from "./sport";

export type PublicStatsCategory = { id: string; label: string };

export type PublicStatsTeam = {
  teamId: string;
  name: string;
  groupId: string;
  groupLabel: string;
  /** Badge de catégorie dans un groupe qui mêle plusieurs catégories. */
  category: CategoryTag | null;
  rank: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  biggestWin: number | null;
  longestWinStreak: number;
  ruptures: number;
  story: number;
  finalsPath: string | null;
  familyPoints: FamilyPoints[];
  radar: RadarAxis[];
};

export type PublicRankEvolution = {
  groupId: string;
  label: string;
  rounds: number[];
  /** Une série par équipe du groupe, dans l'ordre du classement ; `ranks[i]` au tour `rounds[i]`. */
  series: { teamId: string; label: string; ranks: (number | null)[] }[];
};

export type PublicHighlights = {
  groupId: string;
  label: string;
  bestAttack: { team: string; goalsFor: number } | null;
  bestDefense: { team: string; goalsAgainst: number } | null;
  biggestWin: { winner: string; loser: string; gap: number; workshop: string } | null;
};

export type PublicWorkshop = WorkshopSport & { closest: boolean };

export type PublicParticipationView = NonNullable<PublicParticipation>;

export type PublicStatsView = {
  teams: PublicStatsTeam[];
  /** Équipes comparables à chacune (même groupe, elle exceptée), dans l'ordre du sélecteur. */
  compareWith: Record<string, string[]>;
  rankEvolution: PublicRankEvolution[];
  highlights: PublicHighlights[];
  workshops: PublicWorkshop[];
  /** null : section masquée (moins de 10 participant·es). */
  participation: PublicParticipationView | null;
};

export function publicStatsView(
  stats: SportStats,
  participation: PublicParticipation | null,
  categories: PublicStatsCategory[],
): PublicStatsView {
  const groupOrder = new Map(stats.highlights.map((g, i) => [g.groupId, i]));
  const groupLabel = new Map(stats.highlights.map((g) => [g.groupId, g.label]));
  for (const g of stats.rankEvolution) {
    if (!groupOrder.has(g.groupId)) groupOrder.set(g.groupId, groupOrder.size);
    if (!groupLabel.has(g.groupId)) groupLabel.set(g.groupId, g.label);
  }
  const tags = new Map(categories.map((c, colorIndex) => [c.id, { label: c.label, colorIndex }]));
  const categoriesOf = new Map<string, Set<string>>();
  for (const t of stats.teams) {
    const set = categoriesOf.get(t.groupId) ?? new Set<string>();
    set.add(t.categoryId);
    categoriesOf.set(t.groupId, set);
  }

  const sorted = [...stats.teams].sort(
    (a, b) =>
      (groupOrder.get(a.groupId) ?? Infinity) - (groupOrder.get(b.groupId) ?? Infinity) ||
      a.groupId.localeCompare(b.groupId) ||
      a.rank - b.rank ||
      a.name.localeCompare(b.name, "fr"),
  );
  const teams = sorted.map((t) => toPublicTeam(t, groupLabel, categoriesOf, tags));

  const compareWith: Record<string, string[]> = {};
  for (const t of teams) {
    compareWith[t.teamId] = teams.filter((o) => o.groupId === t.groupId && o.teamId !== t.teamId).map((o) => o.teamId);
  }

  const nameOf = new Map(stats.teams.map((t) => [t.teamId, t.name]));
  const name = (id: string) => nameOf.get(id) ?? "";

  const rankEvolution = stats.rankEvolution.map((g): PublicRankEvolution => {
    const steps = g.steps.map((s) => new Map(s.ranks.map((r) => [r.teamId, r.rank])));
    return {
      groupId: g.groupId,
      label: g.label,
      rounds: g.steps.map((s) => s.round),
      series: teams
        .filter((t) => t.groupId === g.groupId)
        .map((t) => ({ teamId: t.teamId, label: t.name, ranks: steps.map((s) => s.get(t.teamId) ?? null) })),
    };
  });

  const highlights = stats.highlights.map(
    (h): PublicHighlights => ({
      groupId: h.groupId,
      label: h.label,
      bestAttack: h.bestAttack && { team: name(h.bestAttack.teamId), goalsFor: h.bestAttack.goalsFor },
      bestDefense: h.bestDefense && { team: name(h.bestDefense.teamId), goalsAgainst: h.bestDefense.goalsAgainst },
      biggestWin: h.biggestWin && {
        winner: name(h.biggestWin.teamIds[0]),
        loser: name(h.biggestWin.teamIds[1]),
        gap: h.biggestWin.gap,
        workshop: h.biggestWin.workshop,
      },
    }),
  );

  const workshops = stats.workshops.map(
    (w): PublicWorkshop => ({
      workshopId: w.workshopId,
      label: w.label,
      familyLabel: w.familyLabel,
      played: w.played,
      averageScore: w.averageScore,
      drawShare: w.drawShare,
      successRate: w.successRate,
      averageGap: w.averageGap,
      closest: w.workshopId === stats.closestWorkshopId,
    }),
  );

  return {
    teams,
    compareWith,
    rankEvolution,
    highlights,
    workshops,
    participation: participation ? publicParticipation(participation, categories) : null,
  };
}

function toPublicTeam(
  t: TeamSport,
  groupLabel: Map<string, string>,
  categoriesOf: Map<string, Set<string>>,
  tags: Map<string, CategoryTag>,
): PublicStatsTeam {
  const merged = (categoriesOf.get(t.groupId)?.size ?? 0) > 1;
  return {
    teamId: t.teamId,
    name: t.name,
    groupId: t.groupId,
    groupLabel: groupLabel.get(t.groupId) ?? tags.get(t.categoryId)?.label ?? "",
    category: merged ? (tags.get(t.categoryId) ?? null) : null,
    rank: t.rank,
    points: t.points,
    wins: t.wins,
    draws: t.draws,
    losses: t.losses,
    goalsFor: t.goalsFor,
    goalsAgainst: t.goalsAgainst,
    biggestWin: t.biggestWin,
    longestWinStreak: t.longestWinStreak,
    ruptures: t.ruptures,
    story: t.story,
    finalsPath: t.finalsPath,
    familyPoints: t.familyPoints.map((f) => ({ familyId: f.familyId, label: f.label, points: f.points })),
    radar: t.radar.map((a) => ({ familyId: a.familyId, label: a.label, value: a.value })),
  };
}

/** Recopie des seuls totaux publics ; catégories dans l'ordre du tournoi. */
function publicParticipation(p: PublicParticipationView, categories: PublicStatsCategory[]): PublicParticipationView {
  const order = new Map(categories.map((c, i) => [c.id, i]));
  return {
    teams: p.teams,
    players: p.players,
    byCategory: [...p.byCategory]
      .sort((a, b) => (order.get(a.categoryId) ?? Infinity) - (order.get(b.categoryId) ?? Infinity))
      .map((c) => ({ categoryId: c.categoryId, label: c.label, teams: c.teams, players: c.players })),
    averageAge: p.averageAge,
    girls: p.girls,
    boys: p.boys,
    cities: p.cities,
  };
}

/** Issue du chargement de la page : vue prête, ou raison de l'absence des statistiques sportives. */
export type PublicStatsResult =
  | { kind: "ready"; view: PublicStatsView }
  | {
      kind: "error";
      reason: "no_schedule" | "read_error";
      /** Participation affichée sous le message (null : section masquée). */
      participation: PublicParticipationView | null;
    };

/**
 * Assemble les deux lectures de la page. Seules les statistiques sportives décident d'une erreur ;
 * la participation reste affichée sous le message. Une participation en erreur ou illisible est
 * journalisée et la section est masquée (null), le reste de la page restant affiché.
 */
export function publicStatsResult(
  fetched: SportStatsFetch,
  participationRead: { data: unknown; error: { message: string } | null },
  categories: PublicStatsCategory[],
): PublicStatsResult {
  let participation: PublicParticipation = null;
  if (participationRead.error) console.error("public_participation_stats", participationRead.error.message);
  else {
    const parsed = publicParticipationSchema.safeParse(participationRead.data);
    if (parsed.success) participation = parsed.data;
    else console.error("public_participation_stats : forme invalide", parsed.error.message);
  }
  if (!fetched.ok) {
    const shown = participation ? publicParticipation(participation, categories) : null;
    return { kind: "error", reason: fetched.reason, participation: shown };
  }
  return { kind: "ready", view: publicStatsView(fetched.stats, participation, categories) };
}

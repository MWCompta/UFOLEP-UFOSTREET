/**
 * Vues de la phase finale lue (`public_finals`) : tableau par tour avec provenance des équipes, score
 * cumulé et rencontre en cours, puis classement final d'une catégorie. Fonctions pures (aucun accès
 * base) ; le calcul des places est celui du domaine (`finalPlacements`, `finalStandings`).
 */
import { finalPlacements, finalStandings, type FinalMatchView, type FinalStandingRow } from "@/domain/finals/placements";
import { matchScore } from "@/domain/finals/score";
import type { StandingRow, TieBreaker } from "@/domain/ranking/standings";
import { groupLabel, groupOf, unitOf, type PlayGroup } from "@/domain/schedule/groups";
import type { BreakKind } from "@/domain/schedule/types";
import { qualifiersFor, type FinalsConfig } from "@/domain/tournament/finals";
import type { TiedGroup } from "@/lib/results/table";
import type { CategoryTag } from "@/lib/schedule/views";
import type { PublicFinalMatch, PublicFinalPeriod, PublicFinals, PublicFinalsCategory } from "./schemas";

/** Ce que la lecture publique apporte à toutes les catégories (`public_finals` : seeding, versus). */
export type FinalsContext = Pick<PublicFinals, "seeding" | "versus">;

export type FinalMatchCard = {
  id: string;
  /** Index de la rencontre dans le tableau. */
  idx: number;
  label: string;
  stage: PublicFinalMatch["stage"];
  teamA: string | null;
  teamB: string | null;
  /** Provenance affichée tant que l'équipe n'est pas connue (et en légende) : « Vainqueur Demi-finale 1 »… */
  sourceLabelA: string;
  sourceLabelB: string;
  /** Score cumulé des périodes saisies. */
  score: { a: number; b: number };
  periods: PublicFinalPeriod[];
  winner: string | null;
  done: boolean;
  /** Au moins une période lancée par la table et rencontre non terminée. */
  live: boolean;
  /** Équipe déclarée forfait (l'adversaire gagne), sinon null. */
  forfeitTeam: string | null;
  /** Tirs au but (mort subite) : affichés entre parenthèses, hors cumul. */
  shootout: { a: number; b: number } | null;
  /**
   * Badge de catégorie des équipes A et B (null tant que l'équipe n'est pas connue) ; présents
   * seulement dans le tableau d'un groupe fusionné jusqu'à la fin.
   */
  categoryA?: CategoryTag | null;
  categoryB?: CategoryTag | null;
};

export type FinalRoundView = { round: number; label: string; matches: FinalMatchCard[] };

const ordinalRank = (n: number) => (n === 1 ? "1er" : `${n}e`);

/** Place du classement final : « 1er », « 2e », « 3e ex æquo »… */
export function placeLabel(place: number, tied: boolean): string {
  return tied ? `${ordinalRank(place)} ex æquo` : ordinalRank(place);
}

const PLURAL: Record<string, string> = {
  "Demi-finale": "Demi-finales",
  "Quart de finale": "Quarts de finale",
  "Huitième de finale": "Huitièmes de finale",
};

/** Nom d'un tour d'après ses rencontres (« Demi-finales », « Finale / Petite finale », « Poule — ronde 1 »). */
function roundLabel(matches: PublicFinalMatch[]): string {
  if (matches.every((m) => m.stage === "pool")) return matches[0].label;
  const names: string[] = [];
  for (const stage of ["main", "third", "placement"] as const) {
    const ms = matches.filter((m) => m.stage === stage);
    if (ms.length === 0) continue;
    if (stage === "placement") {
      names.push("Matchs de classement");
      continue;
    }
    const base = ms[0].label.replace(/ \d+$/, "");
    names.push(ms.length > 1 ? (PLURAL[base] ?? base) : base);
  }
  return names.join(" / ");
}

/** Unité de qualification : groupe fusionné jusqu'à la fin, sinon catégorie. */
export type QualificationUnit = {
  id: string;
  /** Nom de la catégorie, ou du groupe (« Mixte + Féminine »). */
  label: string;
  /** Groupe de rencontre (classement, tirage, rencontres à saisir). */
  groupId: string;
  isGroup: boolean;
  categoryIds: string[];
};

/**
 * Unités de qualification des catégories (`unitOf`), dans l'ordre des catégories, avec leur groupe de
 * rencontre. Sans groupe fusionné jusqu'à la fin : une unité par catégorie.
 */
export function qualificationUnits(categories: { id: string; label: string }[], groups: PlayGroup[]): QualificationUnit[] {
  const units = new Map<string, QualificationUnit>();
  for (const c of categories) {
    const id = unitOf(groups, c.id);
    const unit = units.get(id);
    if (unit) {
      unit.categoryIds.push(c.id);
      continue;
    }
    const group = groups.find((g) => g.id === id);
    units.set(id, {
      id,
      label: group ? groupLabel(group, categories) : c.label,
      groupId: groupOf(groups, c.id),
      isGroup: group !== undefined,
      categoryIds: [c.id],
    });
  }
  return [...units.values()];
}

/**
 * Badge de catégorie de chaque équipe qualifiée d'une unité groupe (catégorie de sa tête de série,
 * couleur = rang dans `categories`) ; null pour une unité catégorie.
 */
export function unitTeamTags(
  cat: PublicFinalsCategory,
  groups: PlayGroup[],
  categories: { id: string; label: string }[],
): Map<string, CategoryTag> | null {
  if (!groups.some((g) => g.id === cat.unitId)) return null;
  const tags = new Map<string, CategoryTag>();
  for (const s of cat.seeds) {
    const colorIndex = categories.findIndex((c) => c.id === s.categoryId);
    if (colorIndex >= 0) tags.set(s.teamId, { label: categories[colorIndex].label, colorIndex });
  }
  return tags;
}

/**
 * Tableau d'une unité : tours dans l'ordre, rencontres dans l'ordre du tableau. `finals.seeding` =
 * mode d'appariement du tournoi (lu dans `public_finals`) : sous tirage au sort le numéro de tête de série n'est pas le rang
 * préliminaire, la provenance est alors « Tête de série N » ; sinon « 1er préliminaire ». Avec
 * `finals.groups` et `categories` (ordre des badges), le tableau d'un groupe fusionné jusqu'à la fin
 * porte le badge de catégorie de chaque équipe (`categoryA`, `categoryB`).
 */
export function bracketView(
  cat: PublicFinalsCategory,
  finals: Pick<FinalsContext, "seeding"> & { groups?: PlayGroup[] },
  categories: { id: string; label: string }[] = [],
): { rounds: FinalRoundView[] } {
  const seeding = finals.seeding;
  const tags = unitTeamTags(cat, finals.groups ?? [], categories);
  const tagOf = (team: string | null) => (team === null ? null : (tags?.get(team) ?? null));
  const labelOf = new Map(cat.matches.map((m) => [m.idx, m.label]));
  const prelimOf = new Map(cat.seeds.map((s) => [s.seed, s.prelimRank]));
  const sourceLabel = (s: PublicFinalMatch["sourceA"]): string => {
    if (s.kind === "seed") {
      return seeding === "draw"
        ? `Tête de série ${s.seed}`
        : `${ordinalRank(prelimOf.get(s.seed) ?? s.seed)} préliminaire`;
    }
    const name = labelOf.get(s.match) ?? `rencontre ${s.match + 1}`;
    return `${s.kind === "winner" ? "Vainqueur" : "Perdant"} ${name}`;
  };

  const sorted = [...cat.matches].sort((x, y) => x.idx - y.idx);
  const byRound = new Map<number, PublicFinalMatch[]>();
  for (const m of sorted) byRound.set(m.round, [...(byRound.get(m.round) ?? []), m]);
  const rounds = [...byRound.entries()]
    .sort(([x], [y]) => x - y)
    .map(([round, ms]) => ({
      round,
      label: roundLabel(ms),
      matches: ms.map((m): FinalMatchCard => {
        const score = matchScore(m.periods.map(periodResult));
        return {
          id: m.id,
          idx: m.idx,
          label: m.label,
          stage: m.stage,
          teamA: m.teamA,
          teamB: m.teamB,
          sourceLabelA: sourceLabel(m.sourceA),
          sourceLabelB: sourceLabel(m.sourceB),
          score: { a: score.a, b: score.b },
          periods: m.periods,
          winner: m.winner,
          done: m.done,
          live: !m.done && m.periods.some((p) => p.launchedAt !== null),
          forfeitTeam: m.forfeitTeam,
          shootout: m.shootoutA !== null && m.shootoutB !== null ? { a: m.shootoutA, b: m.shootoutB } : null,
          ...(tags && { categoryA: tagOf(m.teamA), categoryB: tagOf(m.teamB) }),
        };
      }),
    }));
  return { rounds };
}

function periodResult(p: PublicFinalPeriod) {
  return { mode: p.mode, scoreA: p.scoreA, scoreB: p.scoreB, winner: p.winnerSide };
}

/** « none » : pas de tableau ; « in_progress » : au moins une rencontre à jouer ; « done » : toutes terminées. */
export function finalsState(cat: PublicFinalsCategory | undefined): "none" | "in_progress" | "done" {
  if (!cat || cat.matches.length === 0) return "none";
  return cat.matches.every((m) => m.done) ? "done" : "in_progress";
}

/**
 * Points d'une rencontre de poule finale au barème d'un affrontement (`versus`) : victoire, nul
 * (compté comme une victoire sous `tieCountsAsWin`), défaite ; forfait : 0 pour l'équipe forfait (pas la défaite) et la victoire pour l'adversaire ;
 * double forfait : 0 pour les deux.
 */
export function poolMatchPoints(m: PublicFinalMatch, versus: FinalsContext["versus"]): { a: number; b: number } {
  if (m.decidedBy === "forfeit") {
    if (m.forfeitTeam === null) return { a: 0, b: 0 };
    return m.forfeitTeam === m.teamA ? { a: 0, b: versus.win } : { a: versus.win, b: 0 };
  }
  if (m.done && m.winner === null) {
    const tie = versus.tieCountsAsWin ? versus.win : versus.draw;
    return { a: tie, b: tie };
  }
  const aWon = m.winner !== null && m.winner === m.teamA;
  return { a: aWon ? versus.win : versus.loss, b: aWon ? versus.loss : versus.win };
}

/**
 * Classement final d'une catégorie : préliminaire tant que la phase finale n'est pas terminée (ou
 * absente), puis places décidées par la phase finale. `finals.versus` (barème d'un affrontement, lu
 * dans `public_finals`) et `tieBreakers` (ordre du tournoi) servent au classement d'une poule finale.
 */
export function categoryFinalStandings(
  prelim: StandingRow[],
  cat: PublicFinalsCategory | undefined,
  finals: Pick<FinalsContext, "versus">,
  tieBreakers: TieBreaker[] = [],
): FinalStandingRow[] {
  if (!cat || finalsState(cat) !== "done") return finalStandings(prelim, null);
  const { versus } = finals;
  const views: FinalMatchView[] = cat.matches.map((m) => {
    const score = matchScore(m.periods.map(periodResult));
    return {
      index: m.idx,
      round: m.round,
      stage: m.stage,
      places: m.places,
      teamA: m.teamA,
      teamB: m.teamB,
      // Double forfait en poule : aucune victoire (critère « victoires ») ni point pour personne.
      winner: m.stage === "pool" && m.decidedBy === "forfeit" && m.forfeitTeam === null ? null : m.winner,
      done: m.done,
      score: { a: score.a, b: score.b },
      poolPoints: poolMatchPoints(m, versus),
    };
  });
  const ordered = [...cat.seeds].sort((x, y) => x.seed - y.seed);
  const placements = finalPlacements(
    views,
    ordered.map((s) => s.teamId),
    tieBreakers,
    Object.fromEntries(ordered.map((s) => [s.teamId, s.prelimRank])),
  );
  return finalStandings(prelim, placements);
}

/** Période d'une rencontre à lancer au chrono : (rencontre, indice de période). */
export type FinalSlotRef = { matchId: string; idx: number };

export type FinalPeriodCandidate = FinalSlotRef & {
  categoryId: string;
  round: number;
  matchLabel: string;
  teamA: string;
  teamB: string;
  periodLabel: string;
  minutes: number;
  extra: boolean;
  /** Lancement précédent de cette période (relance), sinon null. */
  launchedAt: string | null;
  /** Période déjà lancée, pas saisie (chrono arrêté en cours de période) : la lancer la relance. */
  relaunch: boolean;
};

/** Libellé d'une période à lancer : « Période N », ou « Relancer la période N » si elle a déjà été lancée. */
export function finalCandidateLabel(c: Pick<FinalPeriodCandidate, "idx" | "relaunch">): string {
  return c.relaunch ? `Relancer la période ${c.idx + 1}` : `Période ${c.idx + 1}`;
}

/**
 * Périodes lançables (spec § 5.5, comme `live_launch_final`) : rencontres prêtes (deux équipes
 * connues) non terminées, chacune avec sa prochaine période = la première non saisie (une prolongation
 * ajoutée est simplement la suivante). Déjà lancée (chrono arrêté en cours de période, saisie pas
 * faite) : `relaunch`, la lancer remet son chrono au nouveau lancement. Une période saisie ne se
 * relance jamais. Ordre : catégories de `public_finals`, rencontres dans l'ordre du tableau.
 */
export function finalPeriodCandidates(finals: PublicFinals): FinalPeriodCandidate[] {
  const out: FinalPeriodCandidate[] = [];
  for (const cat of finals.categories) {
    for (const m of [...cat.matches].sort((x, y) => x.idx - y.idx)) {
      if (m.done || m.teamA === null || m.teamB === null) continue;
      const next = [...m.periods].sort((x, y) => x.idx - y.idx).find((p) => !p.entered);
      if (!next) continue;
      out.push({
        matchId: m.id,
        idx: next.idx,
        categoryId: cat.categoryId,
        round: m.round,
        matchLabel: m.label,
        teamA: m.teamA,
        teamB: m.teamB,
        periodLabel: next.label,
        minutes: next.minutes,
        extra: next.extra,
        launchedAt: next.launchedAt,
        relaunch: next.launchedAt !== null,
      });
    }
  }
  return out;
}

/**
 * Série proposée par défaut : parmi les périodes lançables, celles du tour le moins avancé de chaque
 * catégorie (relances comprises pour trouver ce tour), sans les relances : relancer une période se
 * décide en la cochant.
 */
export function defaultFinalSeries(finals: PublicFinals): FinalSlotRef[] {
  const candidates = finalPeriodCandidates(finals);
  const minRound = new Map<string, number>();
  for (const c of candidates) minRound.set(c.categoryId, Math.min(minRound.get(c.categoryId) ?? c.round, c.round));
  return candidates
    .filter((c) => c.round === minRound.get(c.categoryId) && !c.relaunch)
    .map(({ matchId, idx }) => ({ matchId, idx }));
}

/** Deux périodes cochées dont les rencontres ont une équipe en commun (refusé par `live_launch_final`). */
export function sharesTeam(series: Pick<FinalPeriodCandidate, "teamA" | "teamB">[]): boolean {
  const teams = series.flatMap((c) => [c.teamA, c.teamB]);
  return new Set(teams).size !== teams.length;
}

const parisDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });

/**
 * Jour (`day_index`) d'un lancement de périodes : celui d'un bloc « Phase finale » du planning publié
 * (celui du jour s'il y en a plusieurs), sinon le jour du planning daté d'aujourd'hui (Paris), sinon le
 * dernier jour.
 */
export function finalLaunchDay(
  snapshot: { days: { dayIndex: number; date: string }[]; breaks: { dayIndex: number; kind: BreakKind | string }[] },
  now: Date,
): number {
  const today = snapshot.days.find((d) => d.date === parisDay.format(now))?.dayIndex ?? null;
  const finalsDays = snapshot.breaks.filter((b) => b.kind === "finals").map((b) => b.dayIndex);
  if (finalsDays.length > 0) return today !== null && finalsDays.includes(today) ? today : finalsDays[0];
  return today ?? snapshot.days[snapshot.days.length - 1]?.dayIndex ?? 0;
}

/**
 * Qualifiés d'une unité de qualification d'après son classement préliminaire calculé dans le
 * navigateur (`qualificationRanking` : le groupe fusionné jusqu'à la fin, sinon le groupe filtré sur
 * la catégorie, rangs dans la catégorie) : équipes forfait exclues (le serveur ne compte que les
 * confirmées ou présentes du planning publié : les lignes du classement, hors forfaits), puis les
 * `qualifiersFor` premières. `ties` : égalités du groupe de l'unité ; `tie` : équipes (non forfait,
 * de l'unité) d'une égalité non départagée (`tiedGroups`, tirage requis) qui touche les qualifiés —
 * frontière de qualification ou têtes de série ; null sinon.
 */
export function qualificationOrder(
  rows: StandingRow[],
  cfg: FinalsConfig,
  ties: TiedGroup[],
): { teamCount: number; ranked: string[]; tie: string[] | null } {
  const eligible = [...rows].filter((r) => !r.forfeit).sort((x, y) => x.rank - y.rank);
  const ranked = eligible.slice(0, qualifiersFor(cfg, eligible.length)).map((r) => r.teamId);
  const isEligible = new Set(eligible.map((r) => r.teamId));
  const qualified = new Set(ranked);
  let tie: string[] | null = null;
  for (const g of ties) {
    const members = g.teamIds.filter((teamId) => isEligible.has(teamId));
    if (members.length > 1 && members.some((teamId) => qualified.has(teamId))) {
      tie = members;
      break;
    }
  }
  return { teamCount: eligible.length, ranked, tie };
}

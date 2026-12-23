/**
 * Vues de la phase finale lue (`public_finals`) : tableau par tour avec provenance des équipes, score
 * cumulé et rencontre en cours, puis classement final d'une catégorie. Fonctions pures (aucun accès
 * base) ; le calcul des places est celui du domaine (`finalPlacements`, `finalStandings`).
 */
import { finalPlacements, finalStandings, type FinalMatchView, type FinalStandingRow } from "@/domain/finals/placements";
import { matchScore } from "@/domain/finals/score";
import type { StandingRow, TieBreaker } from "@/domain/ranking/standings";
import { UFOSTREET_DEFAULT_RULES, type ScoringRule } from "@/domain/scoring/rules";
import type { PublicFinalMatch, PublicFinalPeriod, PublicFinalsCategory } from "./schemas";

type VersusRule = Extract<ScoringRule, { type: "versus" }>;
const DEFAULT_VERSUS = UFOSTREET_DEFAULT_RULES.versus as VersusRule;

export type FinalsSeeding = "ranking" | "draw";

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
};

export type FinalRoundView = { round: number; label: string; matches: FinalMatchCard[] };

const ordinalRank = (n: number) => (n === 1 ? "1er" : `${n}e`);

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

/**
 * Tableau d'une catégorie : tours dans l'ordre, rencontres dans l'ordre du tableau. `seeding` = mode
 * d'appariement du tournoi : sous tirage au sort le numéro de tête de série n'est pas le rang
 * préliminaire, la provenance est alors « Tête de série N » ; sinon « 1er préliminaire ».
 */
export function bracketView(
  cat: PublicFinalsCategory,
  opts: { seeding?: FinalsSeeding } = {},
): { rounds: FinalRoundView[] } {
  const seeding = opts.seeding ?? "ranking";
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
 * Classement final d'une catégorie : préliminaire tant que la phase finale n'est pas terminée (ou
 * absente), puis places décidées par la phase finale. `tieBreakers` (ordre du tournoi) et `versus`
 * (barème d'un affrontement, défaut livret UFOSTREET) servent au classement d'une poule finale.
 */
export function categoryFinalStandings(
  prelim: StandingRow[],
  cat: PublicFinalsCategory | undefined,
  opts: { tieBreakers?: TieBreaker[]; versus?: { win: number; draw: number; loss: number } } = {},
): FinalStandingRow[] {
  if (!cat || finalsState(cat) !== "done") return finalStandings(prelim, null);
  const versus = opts.versus ?? DEFAULT_VERSUS;
  const views: FinalMatchView[] = cat.matches.map((m) => {
    const score = matchScore(m.periods.map(periodResult));
    const draw = m.done && m.winner === null;
    const aWon = m.winner !== null && m.winner === m.teamA;
    return {
      index: m.idx,
      round: m.round,
      stage: m.stage,
      places: m.places,
      teamA: m.teamA,
      teamB: m.teamB,
      winner: m.winner,
      done: m.done,
      score: { a: score.a, b: score.b },
      poolPoints: draw
        ? { a: versus.draw, b: versus.draw }
        : { a: aWon ? versus.win : versus.loss, b: aWon ? versus.loss : versus.win },
    };
  });
  const ordered = [...cat.seeds].sort((x, y) => x.seed - y.seed);
  const placements = finalPlacements(
    views,
    ordered.map((s) => s.teamId),
    opts.tieBreakers ?? [],
    Object.fromEntries(ordered.map((s) => [s.teamId, s.prelimRank])),
  );
  return finalStandings(prelim, placements);
}

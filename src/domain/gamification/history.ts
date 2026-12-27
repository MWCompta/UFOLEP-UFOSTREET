/** Classements après chaque tour d'un groupe de rencontre : Remontada et Suspense (spec module 8 § 5.2, § 6). */
import { computeStandings, REST_POINTS } from "@/domain/ranking/standings";
import { closedWorkshops, countedResults, resultMatcher, slotIndex, teamFinished, teamSequence } from "./sequence";
import type { ChallengeState, CollectiveState, GamificationInput } from "./types";

const REMONTADA_MIN_TEAMS = 6;
const SUSPENSE_MIN_TEAMS = 3;

const groupsOf = (input: GamificationInput) => [...new Set(input.snapshot.categories.map((c) => c.groupId))];

/** Équipes retenues du groupe, forfaits compris. */
function retainedTeams(input: GamificationInput, groupId: string): string[] {
  const categories = new Set(input.snapshot.categories.filter((c) => c.groupId === groupId).map((c) => c.id));
  return input.snapshot.teams
    .filter((t) => categories.has(t.categoryId) && input.results.teamStatus[t.teamId])
    .map((t) => t.teamId);
}

const notForfeit = (input: GamificationInput) => (teamId: string) => input.results.teamStatus[teamId] !== "forfeit";

/** Rencontres prévues du groupe, hors ateliers fermés. */
function plannedOfGroup(input: GamificationInput, groupId: string) {
  const closed = closedWorkshops(input);
  return input.snapshot.matches.filter((m) => m.groupId === groupId && !closed.has(m.workshopId));
}

/** Premier créneau qui n'appartient plus au tour : le tour suivant, ou la fin de la timeline. */
function roundCutoff(input: GamificationInput, round: number): number {
  const next = input.snapshot.slots.findIndex((s) => s.kind === "round" && s.round !== null && s.round > round);
  return next < 0 ? input.snapshot.slots.length : next;
}

/** Classements de tous les groupes à la fin du tour ; les pauses de rupture comptent avec le tour qu'elles suivent. */
function standingsAtRoundEnd(input: GamificationInput, round: number) {
  const cutoff = roundCutoff(input, round);
  const results = countedResults(input).filter((r) =>
    r.phase === "rotation" ? r.round !== null && r.round <= round : slotIndex(input.snapshot, r) < cutoff,
  );
  const end = input.standings.rounds.find((r) => r.round === round)?.end;
  return computeStandings({
    ...input.results,
    snapshot: input.standings,
    results,
    story: [],
    restPoints: REST_POINTS,
    now: new Date(end ?? 0),
  });
}

/**
 * Classement du groupe à la fin du tour, équipes forfait retirées. `rank` est
 * la place partagée en cas d'égalité, recalculée sans les forfaits. `all` :
 * classements du tour déjà calculés (un seul calcul pour tous les groupes).
 */
function rankingAfterRound(
  input: GamificationInput,
  groupId: string,
  round: number,
  all: ReturnType<typeof computeStandings> = standingsAtRoundEnd(input, round),
) {
  const rows = (all[groupId] ?? []).filter((row) => !row.forfeit);
  return rows.map((row) => ({
    teamId: row.teamId,
    points: row.points,
    rank: 1 + rows.filter((other) => other.rank < row.rank).length,
  }));
}

export function standingsAfterRound(
  input: GamificationInput,
  groupId: string,
  round: number,
): { teamId: string; points: number }[] {
  return rankingAfterRound(input, groupId, round).map(({ teamId, points }) => ({ teamId, points }));
}

/**
 * Tours du groupe dont le classement est définitif : toutes ses rencontres
 * prévues jusqu'à la fin du tour ont un résultat. Tournoi clos : les tours où
 * quelque chose a été joué.
 */
function finalRounds(input: GamificationInput, groupId: string): number[] {
  const planned = plannedOfGroup(input, groupId);
  const hasResult = resultMatcher(input);
  const counted = countedResults(input).filter((r) => r.groupId === groupId);
  return input.standings.rounds
    .map((r) => r.round)
    .sort((a, b) => a - b)
    .filter((round) => {
      const cutoff = roundCutoff(input, round);
      const start = input.snapshot.slots.findIndex((s) => s.kind === "round" && s.round === round);
      const inRound = (m: (typeof planned)[number] | (typeof counted)[number]) => {
        const slot = slotIndex(input.snapshot, m);
        return slot >= start && slot < cutoff;
      };
      if (input.closed) return counted.some(inRound);
      return planned.some(inRound) && planned.every((m) => slotIndex(input.snapshot, m) >= cutoff || hasResult(m));
    });
}

/** `null` : défi non proposé (groupe de moins de 6 équipes retenues non forfait). */
export function remontada(input: GamificationInput): Record<string, ChallengeState | null> {
  const states: Record<string, ChallengeState | null> = {};
  const byRound = new Map<number, ReturnType<typeof computeStandings>>();
  const standingsOf = (round: number) => {
    if (!byRound.has(round)) byRound.set(round, standingsAtRoundEnd(input, round));
    return byRound.get(round)!;
  };
  for (const groupId of groupsOf(input)) {
    const retained = retainedTeams(input, groupId);
    const size = retained.filter(notForfeit(input)).length;
    if (size < REMONTADA_MIN_TEAMS) {
      for (const teamId of retained) states[teamId] = null;
      continue;
    }
    const rankings = finalRounds(input, groupId).map((round) => ({
      cutoff: roundCutoff(input, round),
      rows: rankingAfterRound(input, groupId, round, standingsOf(round)),
    }));
    // Tant que le groupe joue, un classement de tour peut encore changer : rien n'est raté.
    const groupDone = input.closed || plannedOfGroup(input, groupId).every(resultMatcher(input));
    for (const teamId of retained) {
      const firstSlot = teamSequence(input, teamId)[0]?.slot ?? Infinity;
      let wasLast = false;
      let won = false;
      for (const { cutoff, rows } of rankings) {
        const rank = rows.find((r) => r.teamId === teamId)?.rank;
        // Un tour ne compte qu'une fois que l'équipe a joué au moins une rencontre.
        if (rank === undefined || firstSlot >= cutoff) continue;
        if (wasLast && rank <= Math.ceil(size / 3)) won = true;
        if (rank >= size - 1) wasLast = true;
      }
      const forfeit = !notForfeit(input)(teamId);
      const over = groupDone && teamFinished(input, teamId);
      states[teamId] = forfeit ? "failed" : won ? "won" : over ? "failed" : "pending";
    }
  }
  return states;
}

/** Acquis si, dans un groupe, les deux premières équipes se tenaient à une victoire avant le dernier tour. */
export function suspense(input: GamificationInput): CollectiveState {
  const hasResult = resultMatcher(input);
  let eligible = false;
  let undecided = false;
  for (const groupId of groupsOf(input)) {
    if (retainedTeams(input, groupId).filter(notForfeit(input)).length < SUSPENSE_MIN_TEAMS) continue;
    const planned = plannedOfGroup(input, groupId);
    const rounds = new Set(planned.flatMap((m) => (m.phase === "rotation" ? [m.round!] : [])));
    if (rounds.size < 2) continue;
    eligible = true;
    const last = Math.max(...rounds);
    // Une saisie tardive avant le dernier tour changerait l'écart : tout doit être saisi jusqu'à lui.
    const lastSlot = input.snapshot.slots.findIndex((s) => s.kind === "round" && s.round === last);
    const complete = planned.filter((m) => slotIndex(input.snapshot, m) <= lastSlot).every(hasResult);
    if (!complete && !input.closed) {
      undecided = true;
      continue;
    }
    // Tournoi clos : un dernier tour sans aucun résultat n'a pas eu lieu.
    if (!countedResults(input).some((r) => r.groupId === groupId && r.round === last)) continue;
    const [first, second] = standingsAfterRound(input, groupId, last - 1)
      .map((t) => t.points)
      .sort((a, b) => b - a);
    if (first - second <= REST_POINTS) return "won";
  }
  // Sans groupe éligible, le défi reste en attente jusqu'à la clôture.
  return input.closed || (eligible && !undecided) ? "failed" : "pending";
}

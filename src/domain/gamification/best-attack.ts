/** Meilleure attaque de chaque atelier à score, par groupe de rencontre (spec module 8 § 5.1). */
import { resultMatcher, teamSequence } from "./sequence";
import type { ChallengeState, GamificationInput, TeamChallenge } from "./types";

type Average = { teamId: string; goals: number; matches: number };

/** Compare deux moyennes sans division : une égalité reste exacte. */
const compare = (a: Average, b: Average) => a.goals * b.matches - b.goals * a.matches;

export function bestAttack(input: GamificationInput): Record<string, TeamChallenge[]> {
  const closedWorkshops = new Set(input.live?.closedWorkshopIds ?? []);
  const groupOfCategory = new Map(input.snapshot.categories.map((c) => [c.id, c.groupId]));
  const retained = input.snapshot.teams.filter((t) => input.results.teamStatus[t.teamId]);
  const sequences = new Map(retained.map((t) => [t.teamId, teamSequence(input, t.teamId)]));
  const hasResult = resultMatcher(input);
  const challenges: Record<string, TeamChallenge[]> = Object.fromEntries(retained.map((t) => [t.teamId, []]));

  for (const workshopId of input.scoredWorkshopIds) {
    if (closedWorkshops.has(workshopId)) continue;
    for (const groupId of new Set(groupOfCategory.values())) {
      const planned = input.snapshot.matches.filter((m) => m.workshopId === workshopId && m.groupId === groupId);
      const contenders = retained.filter(
        (t) => groupOfCategory.get(t.categoryId) === groupId && planned.some((m) => m.teamIds.includes(t.teamId)),
      );
      // Attribué seulement quand l'atelier est terminé pour le groupe (le leader changerait sans cesse).
      const done = input.closed || planned.every(hasResult);
      const averages = contenders
        .filter((t) => input.results.teamStatus[t.teamId] !== "forfeit")
        .map((t) => {
          const scores = sequences
            .get(t.teamId)!
            .filter((m) => m.result.workshopId === workshopId)
            .flatMap((m) => (m.mine.goalsFor === null ? [] : [m.mine.goalsFor]));
          return { teamId: t.teamId, goals: scores.reduce((a, b) => a + b, 0), matches: scores.length };
        })
        // Une moyenne nulle (ou aucun score) ne gagne rien.
        .filter((a) => a.goals > 0);
      const best = [...averages].sort((a, b) => compare(b, a))[0];
      const winners = new Set(averages.filter((a) => compare(a, best) === 0).map((a) => a.teamId));

      for (const { teamId } of contenders) {
        const forfeit = input.results.teamStatus[teamId] === "forfeit";
        const state: ChallengeState = forfeit ? "failed" : !done ? "pending" : winners.has(teamId) ? "won" : "failed";
        challenges[teamId].push({ code: "meilleure_attaque", workshopId, state });
      }
    }
  }
  return challenges;
}

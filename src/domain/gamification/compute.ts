/** État complet de la gamification à partir des données du tournoi (spec module 8 § 5, § 6). */
import { bestAttack } from "./best-attack";
import { TEAM_CHALLENGES } from "./catalogue";
import { collectiveChallenges, progress } from "./collective";
import { remontada } from "./history";
import { simpleTeamChallenges } from "./team";
import type { GamificationInput, GamificationState, TeamChallenge } from "./types";

const ORDER = TEAM_CHALLENGES.map((c) => c.code);

export function computeGamification(input: GamificationInput): GamificationState {
  const remontadas = remontada(input);
  const attacks = bestAttack(input);
  const teams: Record<string, TeamChallenge[]> = {};
  for (const { teamId } of input.snapshot.teams) {
    if (!input.results.teamStatus[teamId]) continue;
    const comeback = remontadas[teamId];
    teams[teamId] = [
      ...simpleTeamChallenges(input, teamId),
      // Remontada non proposée (groupe trop petit) : absente de la carte.
      ...(comeback ? [{ code: "remontada" as const, state: comeback }] : []),
      ...(attacks[teamId] ?? []),
    ].sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
  }
  return { teams, collective: collectiveChallenges(input), progress: progress(input) };
}

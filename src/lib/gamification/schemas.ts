/**
 * Forme de `public_gamification` (migration `20261231002600_gamification.sql`) et lignes écrites par
 * `store_tournament_trophies` (spec module 8 § 8, § 11).
 */
import { z } from "zod";
import { COLLECTIVE_CHALLENGES, TEAM_CHALLENGES } from "@/domain/gamification/catalogue";
import type { CollectiveCode, GamificationState, TeamChallengeCode } from "@/domain/gamification/types";

const teamCode = z.enum(TEAM_CHALLENGES.map((c) => c.code));
const collectiveCode = z.enum(COLLECTIVE_CHALLENGES.map((c) => c.code));
const finalState = z.enum(["won", "failed", "not_offered"]);
const int = z.number().int();

export const publicGamificationSchema = z.object({
  /** Paliers de fidélité par équipe (du plus haut au plus bas), sans nom. */
  badges: z.array(z.object({ teamId: z.string(), previous: z.array(int) })),
  scoredWorkshopIds: z.array(z.string()),
  freeze: z.object({ teamIds: z.array(z.string()) }).nullable(),
  checks: z.array(z.object({ dayIndex: int, ok: z.boolean() })),
  launchDelays: z.array(z.object({ dayIndex: int, round: int, seconds: int })),
  /** null tant que le tournoi n'est ni terminé ni archivé. */
  trophies: z
    .object({
      teams: z.array(z.object({ teamId: z.string(), code: teamCode, workshopId: z.string().nullable() })),
      collective: z.array(z.object({ code: collectiveCode, state: finalState })),
      rarity: z.object({
        scope: z.enum(["tournament", "season"]),
        teams: int,
        counts: z.record(z.string(), int),
      }),
    })
    .nullable(),
});
export type PublicGamification = z.infer<typeof publicGamificationSchema>;

export type TrophyRows = {
  teams: { teamId: string; code: TeamChallengeCode; workshopId: string | null }[];
  collective: { code: CollectiveCode; state: "won" | "failed" | "not_offered" }[];
};

/** Trophées à enregistrer : défis d'équipe acquis ; défi collectif encore en attente = raté. */
export function trophyRows(state: GamificationState): TrophyRows {
  return {
    teams: Object.entries(state.teams).flatMap(([teamId, challenges]) =>
      challenges
        .filter((c) => c.state === "won")
        .map((c) => ({ teamId, code: c.code, workshopId: c.workshopId ?? null })),
    ),
    collective: state.collective.map(({ code, state }) => ({ code, state: state === "pending" ? "failed" : state })),
  };
}

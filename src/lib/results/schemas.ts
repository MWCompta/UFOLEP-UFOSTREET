/**
 * Schémas zod des RPC de résultats (`public_results`, `staff_results`) et de
 * l'instantané publié complet (horaires des tours et des blocs) : contrôle de
 * forme avant usage, côté serveur comme dans le navigateur.
 */
import { z } from "zod";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { TIE_BREAKERS } from "@/domain/tournament/settings";

export const COACH_CARD_VALUES = ["cheh", "coach_duel", "double_point"] as const;
const card = z.enum(COACH_CARD_VALUES);
const count = z.number().int().min(0);
const phase = z.enum(["rotation", "rupture"]);

const publicResultTeamSchema = z.object({
  teamId: z.string(),
  score: count.nullable(),
  points: count,
  outcome: z.enum(["win", "draw", "loss", "none"]),
  goalsFor: count.nullable(),
  goalsAgainst: count.nullable(),
  forfeit: z.boolean(),
  card: card.nullable(),
});

const staffResultTeamSchema = publicResultTeamSchema.extend({
  success: z.boolean().nullable(),
  place: z.number().int().min(1).nullable(),
  winner: z.boolean().nullable(),
  coachDuelWon: z.boolean().nullable(),
});

const resultRowShape = {
  matchId: z.string(),
  phase,
  round: z.number().int().nullable(),
  breakIndex: z.number().int().nullable(),
  workshopId: z.string(),
  categoryId: z.string(),
  updatedAt: z.string(),
};

export const publicResultsSchema = z.object({
  results: z.array(z.object({ ...resultRowShape, teams: z.array(publicResultTeamSchema) })),
  story: z.array(z.object({ teamId: z.string(), points: count })),
  teamStatus: z.record(z.string(), z.enum(["confirmed", "present", "forfeit"])),
  forfeitSince: z.record(z.string(), z.string()),
  draws: z.record(z.string(), z.array(z.string())),
  forfeits: z.array(z.object({ matchId: z.string(), teamId: z.string() })),
  classicWorkshopIds: z.array(z.string()),
  tieBreakers: z.array(z.enum(TIE_BREAKERS)),
});
export type PublicResults = z.infer<typeof publicResultsSchema>;

export const staffResultSchema = z.object({
  ...resultRowShape,
  version: z.number().int().min(1),
  enteredBy: z.string().nullable(),
  enteredAt: z.string(),
  teams: z.array(staffResultTeamSchema),
});
export type StaffResult = z.infer<typeof staffResultSchema>;
export type StaffResultTeam = z.infer<typeof staffResultTeamSchema>;

export const staffMatchSchema = z.object({
  matchId: z.string(),
  phase,
  round: z.number().int().nullable(),
  breakIndex: z.number().int().nullable(),
  workshopId: z.string(),
  categoryId: z.string(),
  /** Équipes dans l'ordre de leur position. */
  teamIds: z.array(z.string()),
});
export type StaffMatch = z.infer<typeof staffMatchSchema>;

export const staffResultsSchema = publicResultsSchema.extend({
  results: z.array(staffResultSchema),
  story: z.array(z.object({ teamId: z.string(), points: count, fulfilled: z.boolean() })),
  matches: z.array(staffMatchSchema),
  corrections: z.array(
    z.object({
      matchId: z.string(),
      at: z.string(),
      author: z.string().nullable(),
      reason: z.string().nullable(),
      before: z.unknown(),
      after: z.unknown(),
    }),
  ),
  cardsLeft: z.record(z.string(), z.array(card)),
});
export type StaffResults = z.infer<typeof staffResultsSchema>;

// ---------------------------------------------------------------------------
// Instantané publié complet (staff_schedule / public_schedule → snapshot)
// ---------------------------------------------------------------------------

const breakKind = z.enum(["rupture", "story", "show", "ceremony", "snack", "pause"]);
const ruptureFormat = z.enum(["together", "duels", "passages", "free"]);

const snapshotSchema = z.object({
  generatedAt: z.string(),
  tournament: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    startsOn: z.string(),
    endsOn: z.string(),
  }),
  settings: z.object({
    scenario: z.enum(["single_day", "split_two_days", "rotation_then_finals", "category_per_day", "full_each_day"]),
    oddTeamMode: z.enum(["bye", "trio"]),
    roundMinutes: z.number(),
  }),
  days: z.array(
    z.object({
      dayIndex: z.number(),
      date: z.string(),
      startTime: z.string(),
      targetEndTime: z.string().nullable(),
      roundCount: z.number(),
      categoryIds: z.array(z.string()).nullable(),
    }),
  ),
  timeline: z.array(
    z.object({
      dayIndex: z.number(),
      kind: z.union([z.literal("round"), breakKind]),
      round: z.number().nullable(),
      breakIndex: z.number().nullable(),
      label: z.string(),
      start: z.string(),
      end: z.string(),
    }),
  ),
  rounds: z.array(z.object({ round: z.number(), dayIndex: z.number(), start: z.string(), end: z.string() })),
  breaks: z.array(
    z.object({
      breakIndex: z.number(),
      dayIndex: z.number(),
      afterRound: z.number(),
      kind: breakKind,
      label: z.string(),
      minutes: z.number(),
      workshopId: z.string().nullable(),
      ruptureFormat: ruptureFormat.nullable(),
      start: z.string().nullable(),
      end: z.string().nullable(),
    }),
  ),
  matches: z.array(
    z.object({
      phase,
      round: z.number().nullable(),
      breakIndex: z.number().nullable(),
      dayIndex: z.number().nullable(),
      start: z.string().nullable(),
      end: z.string().nullable(),
      workshopId: z.string(),
      workshopLabel: z.string(),
      locationLabel: z.string(),
      categoryId: z.string(),
      categoryLabel: z.string(),
      teams: z.array(
        z.object({
          teamId: z.string(),
          position: z.number(),
          number: z.number().nullable(),
          name: z.string(),
          plannedAt: z.string().nullable(),
        }),
      ),
    }),
  ),
  teams: z.array(
    z.object({ teamId: z.string(), number: z.number().nullable(), name: z.string(), categoryId: z.string() }),
  ),
  workshops: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      locationLabel: z.string(),
      ruleType: z.string(),
      durationMinutes: z.number(),
      inRotation: z.boolean(),
    }),
  ),
  categories: z.array(z.object({ id: z.string(), label: z.string() })),
});

/** `{ version, publishedAt, snapshot }` des RPC de planning, instantané complet. */
export const fullPublishedScheduleSchema = z.object({
  version: z.number().int(),
  publishedAt: z.string(),
  snapshot: snapshotSchema,
});

// Garde-fou de compilation : le schéma décrit exactement l'instantané publié.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _snapshotMatchesType: Equal<z.infer<typeof snapshotSchema>, PublishedSnapshot> = true;
void _snapshotMatchesType;

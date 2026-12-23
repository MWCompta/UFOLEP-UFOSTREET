/**
 * Schémas zod des RPC de résultats (`public_results`, `staff_results`) et de
 * l'instantané publié complet (horaires des tours et des blocs) : contrôle de
 * forme avant usage, côté serveur comme dans le navigateur.
 */
import { z } from "zod";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { TIE_BREAKERS } from "@/domain/tournament/settings";
import { categorySchema, hasMatchGroup, matchGroupFields, withMatchGroup } from "@/lib/schedule/published";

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

/**
 * Groupe d'une rencontre de staff_results / public_results : `groupId`, ou
 * (RPC antérieure aux groupes) `categoryId`, qui est alors aussi l'identifiant
 * du groupe. `categoryId` est null pour un groupe fusionné.
 */
const resultGroupFields = {
  groupId: z.string().optional(),
  categoryId: z.string().nullable().optional(),
};
const hasResultGroup = (r: { groupId?: string; categoryId?: string | null }) => (r.groupId ?? r.categoryId) != null;
function withResultGroup<T extends { groupId?: string; categoryId?: string | null }>({ groupId, categoryId, ...r }: T) {
  return { ...r, groupId: (groupId ?? categoryId)! };
}
const groupMessage = { message: "groupId ou categoryId attendu" };

const resultRowShape = {
  matchId: z.string(),
  phase,
  round: z.number().int().nullable(),
  breakIndex: z.number().int().nullable(),
  workshopId: z.string(),
  ...resultGroupFields,
  updatedAt: z.string(),
};

export const publicResultsSchema = z.object({
  results: z.array(
    z
      .object({ ...resultRowShape, teams: z.array(publicResultTeamSchema) })
      .refine(hasResultGroup, groupMessage)
      .transform(withResultGroup),
  ),
  story: z.array(z.object({ teamId: z.string(), points: count })),
  teamStatus: z.record(z.string(), z.enum(["confirmed", "present", "forfeit"])),
  forfeitSince: z.record(z.string(), z.string()),
  /** Tirage d'égalité par groupe (`tie_draws.category_id` : identifiant du groupe seul). */
  draws: z.record(z.string(), z.array(z.string())),
  forfeits: z.array(z.object({ matchId: z.string(), teamId: z.string() })),
  classicWorkshopIds: z.array(z.string()),
  tieBreakers: z.array(z.enum(TIE_BREAKERS)),
  /** Bonus qualificatifs par équipe (seulement les équipes dont le bonus est > 0). */
  bonus: z.record(z.string(), count),
});
export type PublicResults = z.infer<typeof publicResultsSchema>;

export const staffResultSchema = z
  .object({
    ...resultRowShape,
    version: z.number().int().min(1),
    enteredBy: z.string().nullable(),
    enteredAt: z.string(),
    teams: z.array(staffResultTeamSchema),
  })
  .refine(hasResultGroup, groupMessage)
  .transform(withResultGroup);
export type StaffResult = z.infer<typeof staffResultSchema>;
export type StaffResultTeam = z.infer<typeof staffResultTeamSchema>;

export const staffMatchSchema = z
  .object({
    matchId: z.string(),
    phase,
    round: z.number().int().nullable(),
    breakIndex: z.number().int().nullable(),
    workshopId: z.string(),
    ...resultGroupFields,
    /** Équipes dans l'ordre de leur position. */
    teamIds: z.array(z.string()),
  })
  .refine(hasResultGroup, groupMessage)
  .transform(withResultGroup);
export type StaffMatch = z.infer<typeof staffMatchSchema>;

export const staffResultsSchema = publicResultsSchema.extend({
  results: z.array(staffResultSchema),
  story: z.array(z.object({ teamId: z.string(), points: count, fulfilled: z.boolean() })),
  matches: z.array(staffMatchSchema),
  /** Identifiant de chaque bloc du déroulé (rencontres libres : `create_free_match`). */
  breaks: z.array(z.object({ breakId: z.string(), breakIndex: z.number().int() })),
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

/**
 * staff_results réduit au chemin d'écriture (limite de calcul des Workers) : seuls les
 * forfaits sont contrôlés ici ; une rencontre ou un résultat est contrôlé à la demande,
 * par identifiant (`staffMatchOf`, `staffResultOf`), pas les centaines d'éléments.
 */
export const staffSaveSchema = z.object({
  matches: z.array(z.unknown()),
  forfeits: z.array(z.object({ matchId: z.string(), teamId: z.string() })),
  results: z.array(z.unknown()),
});
export type StaffSave = z.infer<typeof staffSaveSchema>;

const idOf = (x: unknown) => (typeof x === "object" && x !== null ? (x as { matchId?: unknown }).matchId : undefined);

/** Rencontre `matchId` de staff_results, contrôlée ; null si absente ou illisible. */
export function staffMatchOf(staff: StaffSave, matchId: string): StaffMatch | null {
  const r = staffMatchSchema.safeParse(staff.matches.find((m) => idOf(m) === matchId));
  return r.success ? r.data : null;
}

/** Résultat enregistré de `matchId`, contrôlé ; null si absent ou illisible. */
export function staffResultOf(staff: StaffSave, matchId: string): StaffResult | null {
  const r = staffResultSchema.safeParse(staff.results.find((m) => idOf(m) === matchId));
  return r.success ? r.data : null;
}

/** Identifiants des rencontres déjà saisies. */
export function staffResultIds(staff: StaffSave): Set<unknown> {
  return new Set(staff.results.map(idOf));
}

// ---------------------------------------------------------------------------
// Instantané publié complet (staff_schedule / public_schedule → snapshot)
// ---------------------------------------------------------------------------

const breakKind = z.enum(["rupture", "story", "show", "ceremony", "snack", "pause", "finals"]);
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
    z
      .object({
        phase,
        round: z.number().nullable(),
        breakIndex: z.number().nullable(),
        dayIndex: z.number().nullable(),
        start: z.string().nullable(),
        end: z.string().nullable(),
        workshopId: z.string(),
        workshopLabel: z.string(),
        locationLabel: z.string(),
        ...matchGroupFields,
        teams: z.array(
          z.object({
            teamId: z.string(),
            position: z.number(),
            number: z.number().nullable(),
            name: z.string(),
            plannedAt: z.string().nullable(),
          }),
        ),
      })
      .refine(hasMatchGroup, { message: "groupId ou categoryId attendu" })
      .transform(withMatchGroup),
  ),
  teams: z.array(
    z.object({
      teamId: z.string(),
      number: z.number().nullable(),
      name: z.string(),
      categoryId: z.string(),
      fromRound: z.number().int().optional(),
      absentRounds: z.array(z.tuple([z.number().int(), z.number().int().nullable()])).optional(),
    }),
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
  categories: z.array(categorySchema),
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

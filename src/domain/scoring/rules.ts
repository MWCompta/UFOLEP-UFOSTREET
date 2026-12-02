import { z } from "zod";

export type ScoringRule =
  | { type: "versus"; win: number; draw: number; loss: number; tieCountsAsWin?: boolean }
  | { type: "cooperation"; success: number; failure: number }
  | { type: "winners"; winner: number; other: number; tieCountsAsWin?: boolean }
  | { type: "ranking"; places: number[]; others: number }
  | { type: "contract"; fulfilled: number; failed: number };

const points = z.number().int().min(0).max(100);

export const scoringRuleSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("versus"),
    win: points,
    draw: points,
    loss: points,
    tieCountsAsWin: z.boolean().optional(),
  }),
  z.object({ type: z.literal("cooperation"), success: points, failure: points }),
  z.object({
    type: z.literal("winners"),
    winner: points,
    other: points,
    tieCountsAsWin: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("ranking"),
    places: z
      .array(points)
      .min(1)
      .refine((p) => p.every((v, i) => i === 0 || p[i - 1] >= v), {
        message: "Les points par place doivent être décroissants.",
      }),
    others: points,
  }),
  z.object({ type: z.literal("contract"), fulfilled: points, failed: points }),
]);

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof scoringRuleSchema>, ScoringRule> = true;
void _schemaMatchesType;

/** Barèmes par défaut du livret UFOSTREET. */
export const UFOSTREET_DEFAULT_RULES: Record<
  "versus" | "cooperation" | "winners" | "ranking" | "contract",
  ScoringRule
> = {
  versus: { type: "versus", win: 4, draw: 2, loss: 2 },
  cooperation: { type: "cooperation", success: 4, failure: 2 },
  winners: { type: "winners", winner: 3, other: 0 },
  ranking: { type: "ranking", places: [6, 4, 3], others: 2 },
  contract: { type: "contract", fulfilled: 6, failed: 0 },
};

/** Valide une règle de barème ; lève une ZodError si elle est invalide. */
export function parseScoringRule(input: unknown): ScoringRule {
  return scoringRuleSchema.parse(input);
}

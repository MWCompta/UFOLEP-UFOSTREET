import { z } from "zod";

export const FINALS_FORMATS = [
  "none",
  "final",
  "semis",
  "quarters",
  "full_bracket",
  "placement_all",
  "final_pool",
  "custom",
] as const;
export type FinalsFormat = (typeof FINALS_FORMATS)[number];

export type FinalsConfig = {
  format: FinalsFormat;
  /** Imposé par le format, sauf final_pool / custom (2..64). */
  qualifiers: number | null;
  seeding: "ranking" | "draw";
  /** Pertinent pour semis / quarters. */
  thirdPlace: boolean;
  /** Matchs de classement 5-8 (quarters). */
  placementMatches: boolean;
  tieBreak: "sudden_death" | "extra_time" | "preliminary_rank";
};

export const finalsConfigSchema = z
  .object({
    format: z.enum(FINALS_FORMATS),
    qualifiers: z.number().int().min(2).max(64).nullable(),
    seeding: z.enum(["ranking", "draw"]),
    thirdPlace: z.boolean(),
    placementMatches: z.boolean(),
    tieBreak: z.enum(["sudden_death", "extra_time", "preliminary_rank"]),
  })
  .refine((c) => (c.format !== "final_pool" && c.format !== "custom") || c.qualifiers !== null, {
    message: "Le nombre de qualifiés est requis pour ce format.",
    path: ["qualifiers"],
  });

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof finalsConfigSchema>, FinalsConfig> = true;
void _schemaMatchesType;

export const DEFAULT_FINALS: FinalsConfig = {
  format: "semis",
  qualifiers: 4,
  seeding: "ranking",
  thirdPlace: false,
  placementMatches: false,
  tieBreak: "sudden_death",
};

export const FINALS_LABELS: Record<FinalsFormat, string> = {
  none: "Aucune — classement seul",
  final: "Finale seule",
  semis: "Demi-finales + finale",
  quarters: "Quarts + demi-finales + finale",
  full_bracket: "Tableau complet",
  placement_all: "Matchs de classement pour tous",
  final_pool: "Poule finale",
  custom: "Personnalisé",
};

/** Nombre d'équipes qualifiées pour la phase finale, borné au nombre d'équipes. */
export function qualifiersFor(cfg: FinalsConfig, teamCount: number): number {
  let n: number;
  switch (cfg.format) {
    case "none":
      n = 0;
      break;
    case "final":
      n = 2;
      break;
    case "semis":
      n = 4;
      break;
    case "quarters":
      n = 8;
      break;
    case "full_bracket":
    case "placement_all":
      n = teamCount;
      break;
    case "final_pool":
    case "custom":
      n = cfg.qualifiers ?? 0;
      break;
  }
  return Math.max(0, Math.min(n, teamCount));
}

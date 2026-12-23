import { z } from "zod";
import { DEFAULT_FINAL_TEMPLATES, finalTemplatesSchema, type FinalTemplates } from "@/domain/finals/templates";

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
  /** Composition des rencontres (périodes) copiée à la qualification. */
  templates: FinalTemplates;
};

const FREE_QUALIFIERS_FORMATS: readonly FinalsFormat[] = ["final_pool", "custom"];

export const finalsConfigSchema = z
  .object({
    format: z.enum(FINALS_FORMATS),
    qualifiers: z.number().int().min(2).max(64).nullable(),
    seeding: z.enum(["ranking", "draw"]),
    thirdPlace: z.boolean(),
    placementMatches: z.boolean(),
    tieBreak: z.enum(["sudden_death", "extra_time", "preliminary_rank"]),
    // Configurations déjà stockées sans gabarits : valeur par défaut.
    templates: finalTemplatesSchema.default(() => structuredClone(DEFAULT_FINAL_TEMPLATES)),
  })
  .refine((c) => !FREE_QUALIFIERS_FORMATS.includes(c.format) || c.qualifiers !== null, {
    message: "Le nombre de qualifiés est requis pour ce format.",
    path: ["qualifiers"],
  })
  // Les formats à effectif fixe ignorent le nombre saisi : normalisé à null.
  .transform((c) => (FREE_QUALIFIERS_FORMATS.includes(c.format) ? c : { ...c, qualifiers: null }));

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof finalsConfigSchema>, FinalsConfig> = true;
void _schemaMatchesType;

/** Champs du formulaire « phase finale » qui ont un objet pour un format donné (true = activé). */
export function finalsFieldState(format: FinalsFormat): {
  qualifiers: boolean;
  thirdPlace: boolean;
  placementMatches: boolean;
  seeding: boolean;
  tieBreak: boolean;
} {
  return {
    qualifiers: FREE_QUALIFIERS_FORMATS.includes(format),
    thirdPlace: format === "semis" || format === "quarters" || format === "full_bracket",
    placementMatches: format === "quarters",
    seeding: format !== "none",
    tieBreak: format !== "none",
  };
}

export const DEFAULT_FINALS: FinalsConfig = {
  format: "semis",
  qualifiers: null,
  seeding: "ranking",
  thirdPlace: false,
  placementMatches: false,
  tieBreak: "sudden_death",
  templates: structuredClone(DEFAULT_FINAL_TEMPLATES),
};

/** Remet à leur valeur par défaut les réglages sans objet pour le format (pure, testée). */
export function neutralizeFinals(input: FinalsConfig): FinalsConfig {
  const active = finalsFieldState(input.format);
  return {
    format: input.format,
    qualifiers: active.qualifiers ? input.qualifiers : null,
    seeding: active.seeding ? input.seeding : DEFAULT_FINALS.seeding,
    thirdPlace: active.thirdPlace && input.thirdPlace,
    placementMatches: active.placementMatches && input.placementMatches,
    tieBreak: active.tieBreak ? input.tieBreak : DEFAULT_FINALS.tieBreak,
    templates: input.templates,
  };
}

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

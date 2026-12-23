import { z } from "zod";

export type PeriodMode = "score" | "winner_point";

/** Une période d'un gabarit de rencontre (copiée dans chaque rencontre à la qualification). */
export type PeriodTemplate = {
  label: string;
  /** 1..30 */
  minutes: number;
  mode: PeriodMode;
  workshopId: string | null;
};

export type FinalTemplates = {
  /** Demi-finales, quarts, tableau, classement, poule (1..6 périodes). */
  main: PeriodTemplate[];
  /** Finale et petite finale (1..6 périodes). */
  final: PeriodTemplate[];
};

export const periodTemplateSchema = z.object({
  label: z.string().trim().min(1).max(60),
  minutes: z.number().int().min(1).max(30),
  mode: z.enum(["score", "winner_point"]),
  workshopId: z.string().min(1).nullable(),
});

export const finalTemplatesSchema = z.object({
  main: z.array(periodTemplateSchema).min(1).max(6),
  final: z.array(periodTemplateSchema).min(1).max(6),
});

export const DEFAULT_FINAL_TEMPLATES: FinalTemplates = {
  main: [
    { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
    { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
  ],
  final: [
    { label: "Panna", minutes: 3, mode: "winner_point", workshopId: null },
    {
      label: "Match urbain surprise",
      minutes: 3,
      mode: "winner_point",
      workshopId: null,
    },
    { label: "Basket 3c3", minutes: 6, mode: "score", workshopId: null },
    { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
  ],
};

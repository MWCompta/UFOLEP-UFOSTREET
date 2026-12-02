import { z } from "zod";
import { scoringRuleSchema } from "@/domain/scoring/rules";
import { EVENT_TYPES } from "@/domain/tournament/settings";
import { TOURNAMENT_STATUSES } from "@/domain/tournament/status";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  });

const datesOrdered = (v: { startsOn: string; endsOn: string }) => v.endsOn >= v.startsOn;
const datesIssue = { message: "La fin ne peut pas précéder le début.", path: ["endsOn"] };

const nameField = z.string().trim().min(3).max(120);

export const tournamentDetailsSchema = z
  .object({
    name: nameField,
    eventType: z.enum(EVENT_TYPES),
    startsOn: isoDate,
    endsOn: isoDate,
    location: z.string().trim().max(200),
    description: z.string().trim().max(2000),
  })
  .refine(datesOrdered, datesIssue);

/** Création : même contenu + comité (vide => null, résolu côté action). */
export const tournamentFormSchema = z
  .object({
    committeeId: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable()),
    name: nameField,
    eventType: z.enum(EVENT_TYPES),
    startsOn: isoDate,
    endsOn: isoDate,
    location: z.string().trim().max(200),
    description: z.string().trim().max(2000),
  })
  .refine(datesOrdered, datesIssue);

export const duplicateFormSchema = z
  .object({ name: nameField, startsOn: isoDate, endsOn: isoDate })
  .refine(datesOrdered, datesIssue);

export const statusFormSchema = z.enum(TOURNAMENT_STATUSES);

export const workshopFormSchema = z.object({
  label: z.string().trim().min(1).max(80),
  locationLabel: z.string().trim().max(120),
  educators: z.string().trim().max(300),
  durationMinutes: z.coerce.number().int().min(1).max(240),
  rule: scoringRuleSchema,
});

const optionalYear = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.coerce.number().int().min(1900).max(2100).nullable(),
);

export const GENDER_RULES = ["any", "mixed", "female"] as const;

export const customCategoryFormSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    birthYearMin: optionalYear,
    birthYearMax: optionalYear,
    genderRule: z.enum(GENDER_RULES),
  })
  .refine((v) => v.birthYearMin === null || v.birthYearMax === null || v.birthYearMin <= v.birthYearMax, {
    message: "L'année de début ne peut pas dépasser l'année de fin.",
    path: ["birthYearMax"],
  });

export const customActivityFormSchema = z.object({
  familyId: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(120),
  durationMinutes: z.coerce.number().int().min(1).max(240),
});

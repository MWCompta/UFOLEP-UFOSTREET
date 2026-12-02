import { z } from "zod";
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

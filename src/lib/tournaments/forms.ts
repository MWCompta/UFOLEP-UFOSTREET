import { z } from "zod";
import { scoringRuleSchema } from "@/domain/scoring/rules";
import { finalTemplatesSchema } from "@/domain/finals/templates";
import { DEFAULT_FINALS, FINALS_FORMATS } from "@/domain/tournament/finals";
import { EVENT_TYPES, TIE_BREAKERS } from "@/domain/tournament/settings";
import { parisLocalToIso } from "@/lib/tournaments/paris-time";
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

/** Cases à cocher en français : « oui » / « non » → booléen. */
const yesNo = z.enum(["oui", "non"]).transform((v) => v === "oui");

export const tournamentDetailsSchema = z
  .object({
    name: nameField,
    eventType: z.enum(EVENT_TYPES),
    startsOn: isoDate,
    endsOn: isoDate,
    location: z.string().trim().max(200),
    description: z.string().trim().max(2000),
    /** Absent quand le tournoi est archivé (question en lecture seule) : réglage inchangé. */
    nationalQualifier: yesNo.optional(),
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
    /** Question obligatoire, sans réponse par défaut. */
    nationalQualifier: yesNo,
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
  inRotation: z.boolean(),
});

export const applyDurationSchema = z.object({ durationMinutes: z.coerce.number().int().min(1).max(240) });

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

// --- Onglets Format et Inscriptions -------------------------------------------------

const blankToNull = (v: unknown) => (typeof v === "string" && v.trim() === "" ? null : v);

export const formatFormSchema = z
  .object({
  finalsFormat: z.enum(FINALS_FORMATS),
  qualifiers: z.unknown(),
  seeding: z.enum(["ranking", "draw"]),
  thirdPlace: yesNo,
  placementMatches: yesNo,
  tieBreak: z.enum(["sudden_death", "extra_time", "preliminary_rank"]),
  ruptures: z.coerce.number().int().min(0).max(10),
  storyChallenge: yesNo,
  coachCards: yesNo,
  forfeitPoints: z.coerce.number().int().min(0).max(100),
  forfeitScore: z.coerce.number().int().min(0).max(50),
  scoringBy: z.enum(["table", "scorers"]),
  defaultDurationMinutes: z.coerce.number().int().min(1).max(240),
  /** Ordre de départage (champs cachés répétés) : sans doublon, au moins un critère. */
  tieBreakers: z
    .array(z.enum(TIE_BREAKERS))
    .min(1)
    .refine((t) => new Set(t).size === t.length, { message: "Chaque critère ne peut apparaître qu'une fois." }),
  })
  // Le nombre de qualifiés n'a de sens que pour « poule finale » et « personnalisé » : ignoré sinon.
  .transform((v, ctx) => {
    if (v.finalsFormat !== "final_pool" && v.finalsFormat !== "custom") return { ...v, qualifiers: null as number | null };
    const q = z.preprocess(blankToNull, z.coerce.number().int().min(2).max(64).nullable()).safeParse(v.qualifiers);
    if (!q.success) {
      ctx.addIssue({ code: "custom", message: "Nombre de qualifiés invalide.", path: ["qualifiers"] });
      return z.NEVER;
    }
    return { ...v, qualifiers: q.data as number | null };
  });

export function formatFormInput(formData: FormData) {
  const get = (n: string) => String(formData.get(n) ?? "");
  return {
    finalsFormat: get("finalsFormat"),
    qualifiers: get("qualifiers"),
    // Champs désactivés par le format (non envoyés par le navigateur) : valeurs par défaut.
    seeding: get("seeding") || DEFAULT_FINALS.seeding,
    thirdPlace: get("thirdPlace") || "non",
    placementMatches: get("placementMatches") || "non",
    tieBreak: get("tieBreak") || DEFAULT_FINALS.tieBreak,
    ruptures: get("ruptures"),
    storyChallenge: get("storyChallenge"),
    coachCards: get("coachCards"),
    forfeitPoints: get("forfeitPoints"),
    forfeitScore: get("forfeitScore"),
    scoringBy: get("scoringBy"),
    defaultDurationMinutes: get("defaultDurationMinutes"),
    tieBreakers: formData.getAll("tieBreakers").map(String),
  };
}

/**
 * Composition des rencontres (gabarits `main` et `final`) : champs `tpl.<gabarit>.<n>.<label|minutes|mode|workshopId>`.
 * Les périodes sont lues dans l'ordre des numéros ; la validation (1 à 6 périodes, libellé requis,
 * 1 à 30 minutes) est celle de `finalTemplatesSchema`.
 */
export function finalTemplatesFormInput(formData: FormData): unknown {
  const read = (key: "main" | "final") => {
    const indexes = new Set<number>();
    for (const name of formData.keys()) {
      const m = /^tpl\.(main|final)\.(\d{1,3})\.label$/.exec(name);
      if (m && m[1] === key) indexes.add(Number(m[2]));
    }
    return [...indexes]
      .sort((a, b) => a - b)
      .map((i) => {
        const get = (f: string) => String(formData.get(`tpl.${key}.${i}.${f}`) ?? "");
        const minutes = get("minutes").trim();
        return {
          label: get("label"),
          minutes: minutes === "" ? Number.NaN : Number(minutes),
          mode: get("mode"),
          workshopId: get("workshopId") || null,
        };
      });
  };
  return { main: read("main"), final: read("final") };
}

export function parseFinalTemplates(formData: FormData) {
  return finalTemplatesSchema.safeParse(finalTemplatesFormInput(formData));
}

export const registrationFormSchema = z.object({
  online: yesNo,
  /** datetime-local (heure de Paris) → ISO avec décalage, ou null. */
  closesAt: z.preprocess(
    (v) => {
      const s = typeof v === "string" ? v.trim() : v;
      if (s === "") return null;
      return typeof s === "string" ? (parisLocalToIso(s) ?? "invalid") : s;
    },
    z.string().datetime({ offset: true }).nullable(),
  ),
  maxTeams: z.preprocess(blankToNull, z.coerce.number().int().min(1).max(1000).nullable()),
  waitlist: yesNo,
  minPlayers: z.coerce.number().int().min(1).max(30),
  maxPlayers: z.coerce.number().int().min(1).max(30),
  requireImageConsent: yesNo,
  requireAffiliation: yesNo,
  requireReferentPhone: yesNo,
});

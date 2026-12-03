import { z } from "zod";
import { checkEligibility, type CategoryRule, type EligibilityIssue } from "@/domain/tournament/eligibility";

export type WarningCategory = CategoryRule;

export type WarningPlayer = {
  id: string;
  /** YYYY-MM-DD */
  birthDate: string;
  gender: "F" | "M" | "X" | null;
  eligibilityWaiver: string | null;
};

export type PlayerWarning = { playerId: string; issues: EligibilityIssue[] };

/** Catégorie de la base (bornes éventuellement nulles) → règle d'éligibilité. */
export function toCategoryRule(c: {
  label: string;
  birth_year_min: number | null;
  birth_year_max: number | null;
  gender_rule: string;
}): CategoryRule {
  return {
    label: c.label,
    birthYearMin: c.birth_year_min ?? 0,
    birthYearMax: c.birth_year_max ?? 9999,
    genderRule: c.gender_rule as CategoryRule["genderRule"],
  };
}

/**
 * Problèmes d'éligibilité non levés, par joueur·se. Un·e joueur·se dont
 * l'avertissement a été levé (motif renseigné) est ignoré·e.
 */
export function teamWarnings(players: WarningPlayer[], category: CategoryRule, today: Date): PlayerWarning[] {
  const out: PlayerWarning[] = [];
  for (const p of players) {
    if (p.eligibilityWaiver !== null && p.eligibilityWaiver.trim() !== "") continue;
    const issues = checkEligibility({ birthDate: p.birthDate, gender: p.gender }, category, today);
    if (issues.length > 0) out.push({ playerId: p.id, issues });
  }
  return out;
}

export const TEAM_STATUSES = ["pending", "confirmed", "waitlisted", "rejected", "present", "forfeit"] as const;
export type TeamStatus = (typeof TEAM_STATUSES)[number];

export const TEAM_STATUS_LABELS: Record<TeamStatus, string> = {
  pending: "En attente",
  confirmed: "Confirmée",
  waitlisted: "Liste d'attente",
  rejected: "Refusée",
  present: "Présente",
  forfeit: "Forfait",
};

/** Actions de statut proposées selon le statut courant. */
export const STATUS_ACTIONS: Record<TeamStatus, { to: TeamStatus; label: string }[]> = {
  pending: [
    { to: "confirmed", label: "Confirmer" },
    { to: "rejected", label: "Refuser" },
    { to: "waitlisted", label: "Liste d'attente" },
  ],
  confirmed: [
    { to: "present", label: "Présente" },
    { to: "forfeit", label: "Forfait" },
    { to: "waitlisted", label: "Liste d'attente" },
    { to: "rejected", label: "Refuser" },
  ],
  waitlisted: [
    { to: "confirmed", label: "Confirmer" },
    { to: "rejected", label: "Refuser" },
  ],
  rejected: [
    { to: "confirmed", label: "Confirmer" },
    { to: "waitlisted", label: "Liste d'attente" },
  ],
  present: [{ to: "forfeit", label: "Forfait" }],
  forfeit: [{ to: "confirmed", label: "Confirmer" }],
};

const trimmed = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1).max(max);
const checkbox = z.string().transform((v) => v === "on" || v === "oui");
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  })
  .refine((s) => s >= "1900-01-01" && s <= new Date().toISOString().slice(0, 10));

/** Correction d'une fiche joueur·se (colonnes autorisées en écriture seulement). */
export const playerEditSchema = z
  .object({
    lastName: required(100),
    firstName: required(100),
    birthDate: isoDate,
    gender: z.enum(["", "F", "M", "X"]),
    streetNumber: trimmed(20),
    street: required(200),
    postalCode: z.string().trim().regex(/^[0-9]{5}$/),
    city: required(100),
    parentalConsent: checkbox,
    imageConsent: checkbox,
    affiliation: z.enum(["none", "ufopass", "licence"]),
    licenceNumber: trimmed(50),
  })
  .refine((p) => p.affiliation !== "licence" || p.licenceNumber !== "", { path: ["licenceNumber"] });

/** Correction des champs de l'équipe (statut et numéro passent par RPC). */
export const teamEditSchema = z.object({
  name: z.string().trim().min(2).max(60),
  categoryId: z.string().uuid(),
  organization: trimmed(120),
});

/** Référent·e d'une équipe : absent des équipes formées à partir des joueur·ses seul·es. */
export const teamReferentSchema = z.object({
  referentName: required(100),
  referentEmail: z.string().trim().max(254).email(),
  referentPhone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v === "" || /^\+?[0-9][0-9 .()-]{5,24}$/.test(v)),
});

export const bonusPointsSchema = z.coerce.number().int().min(0).max(100);

export type StoredPlayerAddress = {
  street_number: string | null;
  street: string;
  postal_code: string;
  city: string;
};

/**
 * Colonnes à écrire pour une correction de fiche. L'identifiant BAN ne correspond plus
 * à l'adresse dès qu'un champ d'adresse change : il est alors remis à null.
 */
export function buildPlayerUpdate(stored: StoredPlayerAddress, edited: z.infer<typeof playerEditSchema>) {
  const orNull = (v: string) => (v === "" ? null : v);
  const streetNumber = orNull(edited.streetNumber);
  const addressChanged =
    (stored.street_number ?? null) !== streetNumber ||
    stored.street !== edited.street ||
    stored.postal_code !== edited.postalCode ||
    stored.city !== edited.city;
  return {
    last_name: edited.lastName,
    first_name: edited.firstName,
    birth_date: edited.birthDate,
    gender: orNull(edited.gender),
    street_number: streetNumber,
    street: edited.street,
    postal_code: edited.postalCode,
    city: edited.city,
    ...(addressChanged ? { ban_id: null } : {}),
    parental_consent: edited.parentalConsent,
    image_consent: edited.imageConsent,
    affiliation: edited.affiliation,
    licence_number: edited.affiliation === "licence" ? orNull(edited.licenceNumber) : null,
  };
}

/** Texte affiché pour une équipe sans référent·e (équipe formée à partir des joueur·ses seul·es). */
export const NO_REFERENT_LABEL = "Pas de référent (équipe formée à partir des joueur·ses seul·es)";

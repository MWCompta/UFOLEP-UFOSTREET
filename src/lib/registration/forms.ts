import { z } from "zod";

/** Exigences du tournoi (réglages d'inscription) appliquées au formulaire public. */
export type RegistrationRules = {
  minPlayers: number;
  maxPlayers: number;
  requireImageConsent: boolean;
  requireAffiliation: boolean;
  requireReferentPhone: boolean;
};

export const AFFILIATIONS = ["none", "ufopass", "licence", "tipo"] as const;
/** TIPO : titre fédéral sans numéro, valable en étape départementale mais pas en finale nationale. */
export type Affiliation = "licence" | "ufopass" | "tipo" | "none";
export const AFFILIATION_LABELS: Record<Affiliation, string> = {
  licence: "Licence",
  ufopass: "UFOPASS",
  tipo: "TIPO",
  none: "Aucune",
};
/** Affiliation qui porte un numéro (licence ou UFOPASS) ; TIPO et « Aucune » n'en ont pas. */
export const hasAffiliationNumber = (a: Affiliation): boolean => a === "licence" || a === "ufopass";
export const GENDERS = ["F", "M", "X"] as const;

const trimmed = (max: number) => z.string().trim().max(max);
const required = (max: number) => z.string().trim().min(1).max(max);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  })
  .refine((s) => s >= "1900-01-01" && s <= new Date().toISOString().slice(0, 10));

export const playerSchema = z
  .object({
    lastName: required(100),
    firstName: required(100),
    birthDate: isoDate,
    gender: z.enum(["", ...GENDERS]),
    streetNumber: trimmed(20),
    street: required(200),
    postalCode: z.string().trim().regex(/^[0-9]{5}$/),
    city: required(100),
    banId: trimmed(100),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    inseeCode: z.string().trim().regex(/^([0-9AB]{5})?$/).optional(),
    parentalConsent: z.boolean(),
    imageConsent: z.boolean(),
    affiliation: z.enum(AFFILIATIONS),
    licenceNumber: trimmed(50),
  })
  .refine((p) => ((p.longitude ?? null) === null) === ((p.latitude ?? null) === null), {
    message: "Longitude et latitude vont ensemble.",
    path: ["latitude"],
  })
  .refine((p) => p.affiliation !== "licence" || p.licenceNumber !== "", {
    message: "Le numéro de licence est obligatoire.",
    path: ["licenceNumber"],
  });

const teamSchema = z.object({
  name: z.string().trim().min(2).max(60),
  categoryId: z.string().uuid(),
  organization: trimmed(120),
  referentName: required(100),
  referentEmail: z.string().trim().max(254).email(),
  referentPhone: z
    .string()
    .trim()
    .max(30)
    .refine((v) => v === "" || /^\+?[0-9][0-9 .()-]{5,24}$/.test(v)),
  /** Attestation globale d'autorisation parentale (horodatée par la RPC) : obligatoire. */
  consentAttestation: z.boolean().refine((v) => v, { message: "L'attestation d'autorisation parentale est obligatoire." }),
});

/** Schéma du formulaire d'inscription, borné par les réglages du tournoi. */
export function registrationFormSchema(rules: RegistrationRules) {
  return z
    .object({
      idempotencyKey: z.string().uuid(),
      /** Champ piège : un humain ne le voit pas, un robot le remplit. */
      contact_fax: z.string().max(0),
      team: teamSchema,
      players: z.array(playerSchema).min(rules.minPlayers).max(rules.maxPlayers),
    })
    .superRefine((v, ctx) => {
      if (rules.requireReferentPhone && v.team.referentPhone === "") {
        ctx.addIssue({ code: "custom", path: ["team", "referentPhone"], message: "Le téléphone est obligatoire." });
      }
      v.players.forEach((p, i) => {
        if (rules.requireImageConsent && !p.imageConsent) {
          ctx.addIssue({ code: "custom", path: ["players", i, "imageConsent"], message: "Le droit à l'image est obligatoire." });
        }
        if (rules.requireAffiliation && p.affiliation === "none") {
          ctx.addIssue({ code: "custom", path: ["players", i, "affiliation"], message: "L'affiliation est obligatoire." });
        }
      });
    });
}

export type RegistrationForm = z.infer<ReturnType<typeof registrationFormSchema>>;

/** Code d'erreur d'un formulaire refusé : l'attestation manquante a son propre message. */
export function registrationFormErrorCode(error: z.ZodError): string {
  const missingAttestation = error.issues.some(
    (i) => i.path.length === 2 && i.path[0] === "team" && i.path[1] === "consentAttestation",
  );
  return missingAttestation ? "CONSENT_ATTESTATION_REQUIRED" : "INVALID_FORM";
}

const orNull = (v: string): string | null => (v === "" ? null : v);

/** Valeurs validées → arguments p_team / p_players de submit_team_registration (clés snake_case). */
export function toRpcPayload(form: RegistrationForm) {
  const t = form.team;
  return {
    p_team: {
      category_id: t.categoryId,
      name: t.name,
      organization: t.organization,
      referent_name: t.referentName,
      referent_email: t.referentEmail.toLowerCase(),
      referent_phone: orNull(t.referentPhone),
      consent_attestation: t.consentAttestation,
    },
    p_players: form.players.map((p) => ({
      last_name: p.lastName,
      first_name: p.firstName,
      birth_date: p.birthDate,
      gender: orNull(p.gender),
      street_number: orNull(p.streetNumber),
      street: p.street,
      postal_code: p.postalCode,
      city: p.city,
      ban_id: orNull(p.banId),
      longitude: p.longitude ?? null,
      latitude: p.latitude ?? null,
      insee_code: orNull(p.inseeCode ?? ""),
      parental_consent: p.parentalConsent,
      image_consent: p.imageConsent,
      affiliation: p.affiliation,
      licence_number: hasAffiliationNumber(p.affiliation) ? orNull(p.licenceNumber) : null,
    })),
  };
}

/** Mineur·e le premier jour du tournoi (même règle que la RPC : moins de 18 ans). */
export function isMinorOn(birthDate: string, startsOn: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startsOn);
  if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return false;
  const y = Number(m[1]) - 18;
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const day = m[2] === "02" && m[3] === "29" && !leap ? "28" : m[3];
  const adultBornBefore = `${String(y).padStart(4, "0")}-${m[2]}-${day}`;
  return birthDate > adultBornBefore;
}

// ---------------------------------------------------------------------------
// Inscription individuelle (joueur·se seul·e)
// ---------------------------------------------------------------------------

const phoneSchema = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === "" || /^\+?[0-9][0-9 .()-]{5,24}$/.test(v));

/**
 * Schéma du formulaire « m'inscrire seul·e » : une personne, son contact (responsable légal
 * si mineur·e, sinon elle-même) et l'attestation. `startsOn` (premier jour du tournoi) fixe
 * la majorité ; mineur·e ⇒ autorisation parentale et attestation obligatoires.
 */
export function soloFormSchema(rules: RegistrationRules, startsOn: string) {
  return z
    .object({
      idempotencyKey: z.string().uuid(),
      /** Champ piège : un humain ne le voit pas, un robot le remplit. */
      contact_fax: z.string().max(0),
      categoryId: z.string().uuid(),
      player: playerSchema,
      contact: z.object({
        name: required(100),
        email: z.string().trim().max(254).email(),
        phone: phoneSchema,
      }),
      consentAttestation: z.boolean(),
    })
    .superRefine((v, ctx) => {
      if (rules.requireReferentPhone && v.contact.phone === "") {
        ctx.addIssue({ code: "custom", path: ["contact", "phone"], message: "Le téléphone est obligatoire." });
      }
      if (rules.requireImageConsent && !v.player.imageConsent) {
        ctx.addIssue({ code: "custom", path: ["player", "imageConsent"], message: "Le droit à l'image est obligatoire." });
      }
      if (rules.requireAffiliation && v.player.affiliation === "none") {
        ctx.addIssue({ code: "custom", path: ["player", "affiliation"], message: "L'affiliation est obligatoire." });
      }
      if (isMinorOn(v.player.birthDate, startsOn)) {
        if (!v.player.parentalConsent) {
          ctx.addIssue({ code: "custom", path: ["player", "parentalConsent"], message: "L'autorisation parentale est obligatoire." });
        }
        if (!v.consentAttestation) {
          ctx.addIssue({ code: "custom", path: ["consentAttestation"], message: "L'attestation d'autorisation parentale est obligatoire." });
        }
      }
    });
}

export type SoloForm = z.infer<ReturnType<typeof soloFormSchema>>;

/** Code d'erreur d'un formulaire solo refusé : l'attestation manquante a son propre message. */
export function soloFormErrorCode(error: z.ZodError): string {
  return error.issues.some((i) => i.path.length === 1 && i.path[0] === "consentAttestation")
    ? "CONSENT_ATTESTATION_REQUIRED"
    : "INVALID_FORM";
}

/** Valeurs validées → argument p_agent de submit_free_agent (clés snake_case). */
export function toSoloRpcPayload(form: SoloForm) {
  const p = form.player;
  return {
    p_agent: {
      category_id: form.categoryId,
      last_name: p.lastName,
      first_name: p.firstName,
      birth_date: p.birthDate,
      gender: orNull(p.gender),
      street_number: orNull(p.streetNumber),
      street: p.street,
      postal_code: p.postalCode,
      city: p.city,
      ban_id: orNull(p.banId),
      longitude: p.longitude ?? null,
      latitude: p.latitude ?? null,
      insee_code: orNull(p.inseeCode ?? ""),
      parental_consent: p.parentalConsent,
      image_consent: p.imageConsent,
      affiliation: p.affiliation,
      licence_number: hasAffiliationNumber(p.affiliation) ? orNull(p.licenceNumber) : null,
      contact_name: form.contact.name,
      contact_email: form.contact.email.toLowerCase(),
      contact_phone: orNull(form.contact.phone),
      consent_attestation: form.consentAttestation,
    },
  };
}

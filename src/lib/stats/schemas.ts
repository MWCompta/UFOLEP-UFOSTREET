/**
 * Schémas zod des lectures de statistiques (module 6b, migration `20261227001800_statistics.sql`) :
 * participation complète (`tournament_participation_stats`, chargé·e), participation publique
 * (`public_participation_stats`), consultations (`tournament_page_views`) et familles d'ateliers
 * (`public_workshop_families`). Des totaux seulement : aucune donnée personnelle.
 */
import { z } from "zod";
import type { LiveEvent } from "./organisation";

const count = z.number().int().min(0);

const byCategorySchema = z.array(
  z.object({
    categoryId: z.string(),
    label: z.string(),
    teams: count,
    players: count,
  }),
);

/** Tranches d'âge par année (clés de la base). */
export const AGE_YEAR_KEYS = ["lt11", "11", "12", "13", "14", "15", "16", "17", "gt17"] as const;
/** Tranches des catégories (ni avant ni après). */
export const AGE_BAND_KEYS = ["11-14", "15-17"] as const;

const affiliationCounts = {
  licence: count,
  ufopass: count,
  tipo: count,
  none: count,
};

export const participationStatsSchema = z.object({
  teams: z.object({
    registered: count,
    confirmed: count,
    present: count,
    forfeit: count,
    waitlisted: count,
    online: count,
    onsite: count,
  }),
  players: z.object({
    participants: count,
    present: count,
    forfeit: count,
    registered: count,
    waitlisted: count,
  }),
  /** Équipes présentes / (confirmées + présentes + forfaits) ; null sans équipe. */
  presenceRate: z.number().min(0).max(1).nullable(),
  byCategory: byCategorySchema,
  age: z.object({
    /** null sans participant·e. */
    average: z.number().nullable(),
    byYear: z.object({
      lt11: count,
      "11": count,
      "12": count,
      "13": count,
      "14": count,
      "15": count,
      "16": count,
      "17": count,
      gt17: count,
    }),
    bands: z.array(
      z.object({
        band: z.enum(AGE_BAND_KEYS),
        total: count,
        ...affiliationCounts,
      }),
    ),
  }),
  gender: z.object({ F: count, M: count, X: count, unknown: count }),
  mixedTeams: z.object({ mixed: count, total: count }),
  geography: z.object({
    qpv: count,
    frr: count,
    neither: count,
    unknown: count,
  }),
  topCities: z.array(z.object({ city: z.string(), postalCode: z.string(), players: count })),
  organizations: z.array(z.object({ name: z.string(), teams: count })),
  affiliation: z.object(affiliationCounts),
  /** Repère : licences + UFOPASS sur la cible. */
  threshold: z.object({ count, target: count }),
  image: z.object({ playersWithout: count, teamsConcerned: count }),
});
export type ParticipationStats = z.infer<typeof participationStatsSchema>;

/** Participation publique ; null (réponse valide) : slug inconnu, brouillon ou moins de 10 participant·es. */
export const publicParticipationSchema = z
  .object({
    teams: count,
    players: count,
    byCategory: byCategorySchema,
    averageAge: z.number().nullable(),
    girls: count,
    boys: count,
    cities: count,
  })
  .nullable();
export type PublicParticipation = z.infer<typeof publicParticipationSchema>;

export const pageViewsSchema = z.object({
  total: count,
  days: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), views: count })),
});
export type PageViews = z.infer<typeof pageViewsSchema>;

/**
 * Famille et règle de chaque atelier du tournoi, dans l'ordre des ateliers. La règle n'est contrôlée
 * ici que dans sa forme (objet avec un `type`) : une règle que le barème refuse ne rend pas toute la
 * lecture illisible ; `buildSportStats` la traite comme inconnue.
 */
export const workshopFamiliesSchema = z.array(
  z.object({
    workshopId: z.string(),
    familyId: z.string(),
    familyLabel: z.string(),
    familyOrder: z.number().int(),
    rule: z.looseObject({ type: z.string() }),
  }),
);
export type WorkshopFamily = z.infer<typeof workshopFamiliesSchema>[number];

/** Ligne du journal du chrono (`live_events`), forme de `LiveEvent`. */
const liveEventSchema = z.object({
  at: z.string(),
  kind: z.enum(["launch", "pause", "resume", "stop", "delay", "status"]),
  dayIndex: z.number().int().nullable(),
  slot: z
    .object({
      kind: z.string(),
      round: z.number().int().nullable(),
      breakIndex: z.number().int().nullable(),
      slotSeconds: z.number(),
    })
    .nullable(),
  delayMinutes: z.number().int().nullable(),
  status: z.string().nullable(),
}) satisfies z.ZodType<LiveEvent>;

/**
 * Organisation d'un tournoi (`tournament_organisation_stats`, migration
 * `20261227001900_live_journal.sql`) : journal du chrono, corrections de score (`afterClose` null
 * tant que le tournoi n'a jamais été terminé), staff, rencontres saisies par atelier.
 */
export const organisationStatsSchema = z.object({
  events: z.array(liveEventSchema),
  corrections: z.object({ total: count, afterClose: count.nullable() }),
  staffCount: count,
  resultsByWorkshop: z.array(z.object({ workshopId: z.string(), label: z.string(), entered: count, planned: count })),
});
export type OrganisationStats = z.infer<typeof organisationStatsSchema>;

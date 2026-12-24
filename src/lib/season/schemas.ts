/**
 * Schémas zod des lectures du tableau de bord de saison (module 6c, migrations
 * `20261228002200_season.sql` et `20261228002300_duplicates_badges.sql`) : totaux de saison
 * (`season_stats`, aucune donnée nominative), paires de personnes en double possible
 * (`season_duplicate_candidates`) et décisions prises (`season_person_decisions`).
 */
import { z } from "zod";
import { AGE_BAND_KEYS } from "@/lib/stats/schemas";

const count = z.number().int().min(0);
/** Part de 0 à 1 (4 décimales), null sans dénominateur. */
const share = z.number().min(0).max(1).nullable();
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const affiliationCounts = z.object({ licence: count, ufopass: count, tipo: count, none: count });

export const SEASON_STATUSES = [
  "registration_open",
  "registration_closed",
  "in_progress",
  "finished",
  "archived",
] as const;
export type SeasonStatus = (typeof SEASON_STATUSES)[number];

export const seasonStatsSchema = z.object({
  tournaments: z.object({
    total: count,
    byStatus: z.object(
      Object.fromEntries(SEASON_STATUSES.map((s) => [s, count])) as Record<SeasonStatus, typeof count>,
    ),
  }),
  participation: z.object({
    /** Tournois terminés ou archivés comptés. */
    tournamentsCounted: count,
    teams: z.object({
      /** Équipes inscrites (hors refusées). */
      registered: count,
      present: count,
      online: count,
      onsite: count,
      /** Équipes ayant pris part (confirmées, présentes, forfaits), dénominateur de la part mixte. */
      counted: count,
      mixed: count,
    }),
    players: z.object({ participants: count, present: count }),
    presenceRate: share,
    girls: count,
    boys: count,
    averageAge: z.number().nullable(),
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
    bands: z.object(
      Object.fromEntries(AGE_BAND_KEYS.map((b) => [b, affiliationCounts])) as Record<
        (typeof AGE_BAND_KEYS)[number],
        typeof affiliationCounts
      >,
    ),
    affiliation: affiliationCounts,
    /** Nombres de participant·es (les parts sont calculées à l'affichage). */
    qpv: count,
    frr: count,
    imageConsent: count,
  }),
  loyalty: z.object({ distinctPersons: count, returningPersons: count }),
  rows: z.array(
    z.object({
      tournamentId: z.string(),
      name: z.string(),
      committee: z.string(),
      startsOn: ymd,
      status: z.enum(SEASON_STATUSES),
      nationalQualifier: z.boolean(),
      /** Terminé ou archivé : équipes ayant pris part ; sinon équipes inscrites (hors refusées). */
      teams: count,
      participants: count,
      presenceRate: share,
      girlsShare: share,
      licencesUfopass: count,
      returningShare: share,
    }),
  ),
  cities: z.array(z.object({ city: z.string(), postalCode: z.string(), players: count })),
});
export type SeasonStats = z.infer<typeof seasonStatsSchema>;

/** Fiche d'un·e joueur·se dans une paire (réservée à ceux qui gèrent les tournois du périmètre). */
const ficheSchema = z.object({
  playerId: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  birthDate: ymd,
  tournament: z.string(),
  startsOn: ymd,
});
export type Fiche = z.infer<typeof ficheSchema>;

/** Paires candidates ; a = fiche du tournoi le plus ancien. */
export const duplicatePairsSchema = z.array(z.object({ a: ficheSchema, b: ficheSchema }));
export type DuplicatePair = z.infer<typeof duplicatePairsSchema>[number];

/** Décisions prises (plus récentes d'abord). */
export const personDecisionsSchema = z.array(
  z.object({ a: ficheSchema, b: ficheSchema, same: z.boolean(), decidedAt: z.string().nullable() }),
);
export type PersonDecision = z.infer<typeof personDecisionsSchema>[number];

/**
 * Schéma zod de la RPC anonyme `public_finals` : contrôle de forme avant usage dans le navigateur.
 * Aucune donnée de joueur·se, aucun motif, aucun auteur.
 */
import { z } from "zod";

const count = z.number().int().min(0);

const sourceSchema = z.union([
  z.object({ kind: z.literal("seed"), seed: z.number().int().min(1) }),
  z.object({ kind: z.enum(["winner", "loser"]), match: z.number().int().min(0) }),
]);

const periodSchema = z.object({
  idx: count,
  label: z.string(),
  workshopId: z.string().nullable(),
  minutes: z.number().int().min(1),
  mode: z.enum(["score", "winner_point"]),
  extra: z.boolean(),
  scoreA: count.nullable(),
  scoreB: count.nullable(),
  winnerSide: z.enum(["a", "b"]).nullable(),
  /** Horodatage du lancement par la table ; null tant que la période n'est pas lancée. */
  launchedAt: z.string().nullable(),
  /** Une saisie existe pour cette période. */
  entered: z.boolean(),
});

const matchSchema = z.object({
  id: z.string(),
  idx: count,
  round: z.number().int().min(1),
  stage: z.enum(["main", "third", "placement", "pool"]),
  label: z.string(),
  teamA: z.string().nullable(),
  teamB: z.string().nullable(),
  sourceA: sourceSchema,
  sourceB: sourceSchema,
  places: z.tuple([z.number().int(), z.number().int()]).nullable(),
  winner: z.string().nullable(),
  decidedBy: z.enum(["score", "prelim", "table", "forfeit"]).nullable(),
  forfeitTeam: z.string().nullable(),
  shootoutA: count.nullable(),
  shootoutB: count.nullable(),
  done: z.boolean(),
  periods: z.array(periodSchema),
});

/**
 * Tableau d'une unité de qualification (groupe fusionné jusqu'à la fin, sinon catégorie). `categoryId`
 * = `unitId` (nom gardé pour les lecteurs antérieurs aux groupes : c'est l'identifiant de la catégorie
 * pour une catégorie seule).
 */
const categorySchema = z.object({
  categoryId: z.string(),
  unitId: z.string(),
  /** Nom de la catégorie, ou du groupe (libellés de ses catégories joints par « + »). */
  label: z.string(),
  /**
   * Têtes de série figées à la qualification (`seed` = 1..N ; `prelimRank` = rang préliminaire dans
   * l'unité ; `categoryId` = catégorie de l'équipe).
   */
  seeds: z.array(
    z.object({
      seed: z.number().int().min(1),
      teamId: z.string(),
      prelimRank: z.number().int().min(1),
      categoryId: z.string(),
    }),
  ),
  matches: z.array(matchSchema),
});

/** Groupe de rencontre de plusieurs catégories (même forme que `PlayGroup`). */
const groupSchema = z.object({ id: z.string(), categoryIds: z.array(z.string()), finalsMerged: z.boolean() });

export const publicFinalsSchema = z.object({
  /** Appariements du tournoi : sous tirage au sort, le numéro de tête de série n'est pas le rang préliminaire. */
  seeding: z.enum(["ranking", "draw"]),
  /** Barème d'un affrontement du tournoi (points de la poule finale). */
  versus: z.object({ win: count, draw: count, loss: count, tieCountsAsWin: z.boolean().default(false) }),
  /** Groupes de plusieurs catégories : ils fixent les unités de qualification (`unitOf`). */
  groups: z.array(groupSchema).default([]),
  /** Une entrée par unité qualifiée. */
  categories: z.array(categorySchema),
});
export type PublicFinals = z.infer<typeof publicFinalsSchema>;
export type PublicFinalsCategory = PublicFinals["categories"][number];
export type PublicFinalMatch = PublicFinalsCategory["matches"][number];
export type PublicFinalPeriod = PublicFinalMatch["periods"][number];

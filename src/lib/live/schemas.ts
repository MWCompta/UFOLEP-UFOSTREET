/**
 * Forme de `public_live` (anon) : état du déroulé, retards par jour, ateliers
 * fermés et état de l'écran géant ; jamais de motif de fermeture ni d'auteur.
 */
import { z } from "zod";

const slotRefSchema = z.object({
  dayIndex: z.number().int(),
  kind: z.enum(["round", "break", "final"]),
  round: z.number().int().nullable(),
  breakIndex: z.number().int().nullable(),
});

export const publicLiveSchema = z.object({
  tournamentId: z.string(),
  /** Heure du serveur au moment de la lecture (écart d'horloge du navigateur). */
  serverNow: z.string().refine((s) => !Number.isNaN(Date.parse(s))),
  state: z.object({
    status: z.enum(["idle", "running", "paused", "over"]),
    slot: slotRefSchema.nullable(),
    /**
     * Périodes du créneau « final » en cours (vide pour un tour ou un bloc ; absent d'une
     * base pas encore migrée au module 5).
     */
    finalSlots: z.array(z.object({ matchId: z.string(), idx: z.number().int() })).default([]),
    startedAt: z.string().nullable(),
    pausedAt: z.string().nullable(),
    pausedSeconds: z.number(),
    playSeconds: z.number(),
    slotSeconds: z.number(),
  }),
  launched: z.array(slotRefSchema),
  delays: z.array(z.object({ dayIndex: z.number().int(), seconds: z.number().int(), fromStart: z.string() })),
  closedWorkshopIds: z.array(z.string()),
  screen: z.object({
    mode: z.enum(["rotation", "announcement", "podium", "finals"]),
    announcement: z.string().nullable(),
  }),
});

export type PublicLive = z.infer<typeof publicLiveSchema>;

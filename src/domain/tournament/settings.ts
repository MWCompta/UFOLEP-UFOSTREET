import { z } from "zod";

export const EVENT_TYPES = ["rdv", "final_departmental", "final_regional", "other"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const TIE_BREAKERS = [
  "points",
  "goal_difference",
  "goals_for",
  "wins",
  "head_to_head",
  "classic_points",
  "draw",
] as const;

export type TournamentSettings = {
  registration: {
    online: boolean;
    closesAt: string | null;
    maxTeams: number | null;
    waitlist: boolean;
    minPlayers: number;
    maxPlayers: number;
    requireImageConsent: boolean;
    requireAffiliation: boolean;
    requireReferentPhone: boolean;
  };
  defaultDurationMinutes: number;
  ruptures: number;
  storyChallenge: boolean;
  coachCards: boolean;
  forfeitPoints: number;
  tieBreakers: (typeof TIE_BREAKERS)[number][];
};

export const tournamentSettingsSchema = z.object({
  registration: z
    .object({
      online: z.boolean(),
      closesAt: z.string().min(1).nullable(),
      maxTeams: z.number().int().min(1).nullable(),
      waitlist: z.boolean(),
      minPlayers: z.number().int().min(1).max(30),
      maxPlayers: z.number().int().min(1).max(30),
      requireImageConsent: z.boolean(),
      requireAffiliation: z.boolean(),
      requireReferentPhone: z.boolean(),
    })
    .refine((r) => r.minPlayers <= r.maxPlayers, {
      message: "Le minimum de joueurs ne peut pas dépasser le maximum.",
      path: ["minPlayers"],
    }),
  // Le règlement (≥ 8 min) est un défaut, pas une contrainte.
  defaultDurationMinutes: z.number().int().min(1).max(120),
  ruptures: z.number().int().min(0).max(10),
  storyChallenge: z.boolean(),
  coachCards: z.boolean(),
  forfeitPoints: z.number().int().min(0).max(100),
  tieBreakers: z
    .array(z.enum(TIE_BREAKERS))
    .min(1)
    .refine((t) => new Set(t).size === t.length, {
      message: "Chaque critère ne peut apparaître qu'une fois.",
    }),
});

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof tournamentSettingsSchema>, TournamentSettings> = true;
void _schemaMatchesType;

export function defaultSettings(eventType: EventType): TournamentSettings {
  const isFinal = eventType === "final_departmental" || eventType === "final_regional";
  return {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 3,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: true,
    },
    defaultDurationMinutes: 10,
    ruptures: isFinal ? 4 : 2,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    tieBreakers: ["points", "goal_difference", "goals_for", "draw"],
  };
}

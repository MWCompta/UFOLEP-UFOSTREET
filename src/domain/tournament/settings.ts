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

export const TIE_BREAKER_LABELS: Record<(typeof TIE_BREAKERS)[number], string> = {
  points: "Points",
  goal_difference: "Différence de buts/points",
  goals_for: "Buts/points marqués",
  wins: "Nombre de victoires",
  head_to_head: "Confrontation directe",
  classic_points: "Points des défis classiques",
  draw: "Tirage au sort",
};

export const COACH_CARDS_INTRO =
  "Chaque équipe dispose d'une carte de chaque type pour toute la journée. Une carte se joue au début d'une rencontre (avant le coup d'envoi) et n'est plus utilisable ensuite.";

export const COACH_CARDS: { name: string; effect: string }[] = [
  { name: "CHEH −1", effect: "un·e joueur·se de l'équipe adverse est exclu·e de la rencontre." },
  {
    name: "Duel des coachs",
    effect:
      "pierre-feuille-ciseaux entre coachs en 3 points gagnants ; le coach vainqueur fait commencer son équipe avec 1 point dans la rencontre.",
  },
  {
    name: "Double point",
    effect:
      "les points de classement de la rencontre sont doublés en cas de victoire de l'équipe qui l'a jouée (sans effet en cas de nul ou de défaite).",
  },
];

export const COACH_CARDS_TEXT = `${COACH_CARDS_INTRO} ${COACH_CARDS.map((c) => `${c.name} : ${c.effect}`).join(" ")}`;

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
  /** Onglets enregistrés au moins une fois (liste de contrôle du tournoi). */
  configured: { format: boolean; registration: boolean };
  ruptures: number;
  storyChallenge: boolean;
  coachCards: boolean;
  forfeitPoints: number;
  /** Score attribué à l'adversaire d'un forfait en duel (ex. 3-0). */
  forfeitScore: number;
  /** Qui saisit les résultats : animateur·rices + table, ou table seule. */
  scoringBy: "table" | "scorers";
  tieBreakers: (typeof TIE_BREAKERS)[number][];
  /** Tournoi qui désigne l'équipe (ou les équipes) envoyée(s) à la finale nationale. */
  nationalQualifier: boolean;
};

export const tournamentSettingsSchema = z.object({
  registration: z
    .object({
      online: z.boolean(),
      closesAt: z.string().datetime({ offset: true }).nullable(),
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
  defaultDurationMinutes: z.number().int().min(1).max(240),
  configured: z
    .object({ format: z.boolean(), registration: z.boolean() })
    .default({ format: false, registration: false }),
  ruptures: z.number().int().min(0).max(10),
  storyChallenge: z.boolean(),
  coachCards: z.boolean(),
  forfeitPoints: z.number().int().min(0).max(100),
  forfeitScore: z.number().int().min(0).max(50).default(3),
  scoringBy: z.enum(["table", "scorers"]).default("scorers"),
  tieBreakers: z
    .array(z.enum(TIE_BREAKERS))
    .min(1)
    .refine((t) => new Set(t).size === t.length, {
      message: "Chaque critère ne peut apparaître qu'une fois.",
    }),
  // Tournois créés avant l'option : qualifiants (comportement inchangé).
  nationalQualifier: z.boolean().default(true),
});

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof tournamentSettingsSchema>, TournamentSettings> = true;
void _schemaMatchesType;

/** Faux seulement si le chargé a répondu « Non » (réglage absent : qualifiant). */
export function isNationalQualifier(settings: Pick<TournamentSettings, "nationalQualifier">): boolean {
  return settings.nationalQualifier !== false;
}

/** Défauts d'un tournoi, sauf `nationalQualifier` : la création exige la réponse du chargé. */
export function defaultSettings(eventType: EventType): Omit<TournamentSettings, "nationalQualifier"> {
  const isFinal = eventType === "final_departmental" || eventType === "final_regional";
  return {
    registration: {
      online: true,
      closesAt: null,
      maxTeams: null,
      waitlist: true,
      minPlayers: 5,
      maxPlayers: 8,
      requireImageConsent: false,
      requireAffiliation: false,
      requireReferentPhone: true,
    },
    defaultDurationMinutes: 10,
    configured: { format: false, registration: false },
    ruptures: isFinal ? 4 : 2,
    storyChallenge: true,
    coachCards: true,
    forfeitPoints: 0,
    forfeitScore: 3,
    scoringBy: "scorers",
    tieBreakers: ["points", "goal_difference", "goals_for", "draw"],
  };
}

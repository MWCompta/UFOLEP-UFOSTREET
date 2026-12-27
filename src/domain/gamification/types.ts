/** Types d'entrée et d'état de la gamification (spec module 8 § 3 bis, § 5, § 6). */
import type { DayDelay } from "@/domain/live/shift";
import type { StandingInput, StandingsSnapshot } from "@/domain/ranking/standings";

export type TeamChallengeCode =
  | "serie"
  | "invaincus"
  | "equilibristes"
  | "meilleure_attaque"
  | "remontada"
  | "muraille"
  | "rebond"
  | "finisseurs"
  | "briseurs"
  | "tir_groupe"
  | "demarrage";
export type CollectiveCode = "personne_banc" | "zero_forfait" | "dans_les_temps" | "tous_presents" | "suspense";
export type ChallengeState = "pending" | "won" | "failed";
export type CollectiveState = ChallengeState | "not_offered";
export type TeamChallenge = { code: TeamChallengeCode; workshopId?: string; state: ChallengeState };

export type GamificationSlot = {
  dayIndex: number;
  kind: "round" | "break";
  round: number | null;
  breakIndex: number | null;
  start: string;
};

export type GamificationSnapshot = {
  /** Tours et pauses de rupture, dans l'ordre de la timeline. */
  slots: GamificationSlot[];
  matches: {
    phase: "rotation" | "rupture";
    round: number | null;
    breakIndex: number | null;
    workshopId: string;
    groupId: string;
    teamIds: string[];
  }[];
  teams: { teamId: string; categoryId: string }[];
  categories: { id: string; groupId: string }[];
  days: { dayIndex: number; categoryIds: string[] | null }[];
  workshops: { id: string; label: string }[];
};

export type GamificationResult = {
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  workshopId: string;
  groupId: string;
  teams: {
    teamId: string;
    outcome: "win" | "draw" | "loss" | "none";
    goalsFor: number | null;
    goalsAgainst: number | null;
    forfeit: boolean;
    points: number;
    score: number | null;
    card: string | null;
  }[];
};

/** Ce que le classement lit en plus des résultats ; `PublicResults` le satisfait tel quel. */
export type PublicResultsLike = Pick<
  StandingInput,
  "story" | "teamStatus" | "forfeitSince" | "draws" | "classicWorkshopIds" | "tieBreakers" | "bonus"
>;

export type GamificationInput = {
  snapshot: GamificationSnapshot;
  standings: StandingsSnapshot;
  results: PublicResultsLike & { results: GamificationResult[] };
  live: {
    launched: {
      dayIndex: number;
      kind: "round" | "break" | "final";
      round: number | null;
      breakIndex: number | null;
    }[];
    delays: DayDelay[];
    closedWorkshopIds: string[];
  } | null;
  /**
   * Retard du jour relevé au lancement de chaque tour (`round_launch_delays`) ;
   * `day_delays`, écrasé par les lancements suivants, ne le garde pas. `null` : illisible.
   */
  launchDelays: { dayIndex: number; round: number; seconds: number }[] | null;
  presence: { freeze: { teamIds: string[] } | null; checks: { dayIndex: number; ok: boolean }[] } | null;
  /** Ateliers à score (règle `versus`), lus par `public_gamification`. */
  scoredWorkshopIds: string[];
  /** Tournoi terminé ou archivé : tout ce qui reste « à la fin » est évalué. */
  closed: boolean;
};

export type GamificationState = {
  teams: Record<string, TeamChallenge[]>;
  collective: { code: CollectiveCode; state: CollectiveState }[];
  progress: { played: number; planned: number };
};

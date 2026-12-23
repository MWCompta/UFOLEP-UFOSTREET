export type Scenario =
  | "single_day"
  | "split_two_days"
  | "rotation_then_finals"
  | "category_per_day"
  | "full_each_day";

export type RuptureFormat = "together" | "duels" | "passages" | "free";

export type BreakKind =
  | "rupture"
  | "story"
  | "show"
  | "ceremony"
  | "snack"
  | "pause"
  | "finals";

export type ScheduleDay = {
  dayIndex: number;
  /** AAAA-MM-JJ */
  date: string;
  /** HH:MM */
  startTime: string;
  targetEndTime: string | null;
  roundCount: number;
  categoryIds: string[] | null;
};

export type ScheduleBreak = {
  dayIndex: number;
  /** Numéro de tour global après lequel le bloc s'insère (0 = début de journée). */
  afterRound: number;
  kind: BreakKind;
  label: string;
  minutes: number;
  workshopId?: string;
  ruptureFormat?: RuptureFormat;
  sortOrder: number;
};

export type PlannedTeam = {
  teamId: string;
  position: number;
  /** ISO */
  plannedAt?: string;
};

export type PlannedMatch = {
  phase: "rotation" | "rupture";
  round?: number;
  breakIndex?: number;
  workshopId: string;
  /** Groupe de rencontre : toutes les équipes de la rencontre en sont. */
  groupId: string;
  teams: PlannedTeam[];
};

/** Charge utile de save_schedule (mêmes noms de champs que la migration). */
export type ScheduleDraft = {
  settings: { scenario: Scenario; oddTeamMode: "bye" | "trio"; seed: number };
  roundMinutes: number;
  days: ScheduleDay[];
  breaks: ScheduleBreak[];
  matches: PlannedMatch[];
};

export type TeamRef = {
  id: string;
  number: number | null;
  name: string;
  categoryId: string;
  /** Groupe de rencontre de la catégorie (`groupOf`) : l'unité de jeu du planning. */
  groupId: string;
  status: string;
};

export type WorkshopRef = {
  id: string;
  label: string;
  locationLabel: string;
  ruleType: string;
  durationMinutes: number;
  inRotation: boolean;
  isRupture: boolean;
  ruptureFormat: RuptureFormat;
};

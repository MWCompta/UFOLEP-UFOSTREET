/**
 * Préparation et génération du planning, côté navigateur (assistant, Web
 * Worker, déroulé). Aucune de ces fonctions ne doit tourner côté serveur :
 * la génération est trop coûteuse pour la limite de calcul de Cloudflare.
 */
import { capacityNotice } from "@/domain/schedule/capacity";
import { roundsOf } from "@/domain/schedule/conflicts";
import { generateRotation } from "@/domain/schedule/generator";
import { evaluateRotation, type QualityReport } from "@/domain/schedule/quality";
import { buildRuptureMatches, passagesOverrun, type RuptureInput } from "@/domain/schedule/ruptures";
import { computeTimeline } from "@/domain/schedule/timeline";
import type {
  PlannedMatch,
  Scenario,
  ScheduleBreak,
  ScheduleDay,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const SCHEDULABLE = new Set(["confirmed", "present"]);

/** Équipes à planifier : confirmées, présentes, et forfaits déjà au planning (ils y restent). */
export function schedulableTeams(teams: TeamRef[], saved: ScheduleDraft | null): TeamRef[] {
  const inSchedule = new Set(saved?.matches.flatMap((m) => m.teams.map((t) => t.teamId)) ?? []);
  return teams.filter((t) => SCHEDULABLE.has(t.status) || (t.status === "forfeit" && inSchedule.has(t.id)));
}

/** Vrai si une catégorie a un effectif impair (question « équipe impaire » de l'assistant). */
export function hasOddCategory(teams: TeamRef[]): boolean {
  const sizes = new Map<string, number>();
  for (const t of teams) sizes.set(t.categoryId, (sizes.get(t.categoryId) ?? 0) + 1);
  return [...sizes.values()].some((n) => n % 2 === 1 && n >= 3);
}

/** Tours cumulés avant chaque jour (r0) et à sa fin (r1). */
export function dayRoundRanges(days: ScheduleDay[]): Map<number, { r0: number; r1: number }> {
  const ranges = new Map<number, { r0: number; r1: number }>();
  let r = 0;
  for (const d of [...days].sort((a, b) => a.dayIndex - b.dayIndex)) {
    ranges.set(d.dayIndex, { r0: r, r1: r + d.roundCount });
    r += d.roundCount;
  }
  return ranges;
}

/**
 * Blocs proposés par l'assistant : le 11 Story en parallèle (si activé) et
 * les ruptures demandées par les réglages, une par atelier de rupture,
 * réparties dans la rotation (ou le jour 2 pour « temps forts le jour 2 »).
 */
export function defaultBreaks(input: {
  days: ScheduleDay[];
  workshops: WorkshopRef[];
  ruptures: number;
  storyChallenge: boolean;
  scenario?: Scenario;
}): ScheduleBreak[] {
  const days = [...input.days].sort((a, b) => a.dayIndex - b.dayIndex);
  if (days.length === 0) return [];
  const ranges = dayRoundRanges(days);
  const total = days.reduce((s, d) => s + d.roundCount, 0);
  const breaks: Omit<ScheduleBreak, "sortOrder">[] = [];

  if (input.storyChallenge) {
    breaks.push({ dayIndex: days[0].dayIndex, afterRound: 0, kind: "story", label: "11 Story (en parallèle)", minutes: 0 });
  }

  const ruptureWorkshops = input.workshops.filter((w) => w.isRupture).slice(0, Math.max(0, input.ruptures));
  const highlightDay =
    input.scenario === "rotation_then_finals" ? days.find((d, i) => i > 0 && d.roundCount === 0) : undefined;
  const dayOfRound = (round: number) =>
    days.find((d) => {
      const { r0, r1 } = ranges.get(d.dayIndex)!;
      return round > r0 && round <= r1;
    }) ?? days[0];

  ruptureWorkshops.forEach((w, i) => {
    let dayIndex: number;
    let afterRound: number;
    if (highlightDay) {
      dayIndex = highlightDay.dayIndex;
      afterRound = ranges.get(highlightDay.dayIndex)!.r0;
    } else {
      afterRound = Math.round(((i + 1) * total) / (ruptureWorkshops.length + 1));
      dayIndex = afterRound === 0 ? days[0].dayIndex : dayOfRound(afterRound).dayIndex;
    }
    breaks.push({
      dayIndex,
      afterRound,
      kind: "rupture",
      label: w.label,
      minutes: w.durationMinutes,
      workshopId: w.id,
      ruptureFormat: w.ruptureFormat,
    });
  });

  return breaks.map((b, sortOrder) => ({ ...b, sortOrder }));
}

const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Paires d'adversaires déjà formées en rotation. */
function rotationOpponents(matches: PlannedMatch[]): [string, string][] {
  const seen = new Map<string, [string, string]>();
  for (const m of matches) {
    if (m.phase !== "rotation") continue;
    const ids = m.teams.map((t) => t.teamId);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) seen.set(pairKey(ids[i], ids[j]), [ids[i], ids[j]]);
  }
  return [...seen.values()];
}

export type RuptureOverrun = { breakIndex: number; minutes: number };

/** Hachage FNV-1a 32 bits d'une chaîne. */
function hashString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Entrées des blocs de rupture à préparer. La graine d'un bloc dépend de son
 * atelier (et de son rang parmi les blocs du même atelier), pas de sa place
 * dans la liste : déplacer un bloc ne rebat ni les duels ni l'ordre de passage.
 */
function ruptureInputs(draft: ScheduleDraft, teams: TeamRef[]): RuptureInput[] {
  const rotation = draft.matches.filter((m) => m.phase === "rotation");
  const timeline = computeTimeline(draft);
  const allCategories = [...new Set(teams.map((t) => t.categoryId))];
  const priorOpponents = rotationOpponents(rotation);
  const occurrences = new Map<string, number>();
  const inputs: RuptureInput[] = [];

  draft.breaks.forEach((brk, breakIndex) => {
    if (brk.kind !== "rupture" || !brk.workshopId || !brk.ruptureFormat) return;
    const occurrence = occurrences.get(brk.workshopId) ?? 0;
    occurrences.set(brk.workshopId, occurrence + 1);
    const entry = timeline.find((e) => e.breakIndex === breakIndex);
    const day = draft.days.find((d) => d.dayIndex === brk.dayIndex);
    if (!entry || !day) return;
    const categoryIds = day.categoryIds ? allCategories.filter((c) => day.categoryIds!.includes(c)) : allCategories;
    inputs.push({
      breakIndex,
      brk,
      blockStart: entry.start,
      teams: teams.filter((t) => categoryIds.includes(t.categoryId)),
      categoryIds,
      priorOpponents,
      seed: (draft.settings.seed + hashString(`${brk.workshopId}#${occurrence}`)) >>> 0,
    });
  });
  return inputs;
}

/** Dépassements des blocs de passages, sans recalculer les rencontres. */
export function ruptureOverruns(draft: ScheduleDraft, teams: TeamRef[]): RuptureOverrun[] {
  return overrunsOf(ruptureInputs(draft, teams));
}

function overrunsOf(inputs: RuptureInput[]): RuptureOverrun[] {
  const overruns: RuptureOverrun[] = [];
  for (const input of inputs) {
    if (input.brk.ruptureFormat !== "passages") continue;
    const over = passagesOverrun(input);
    if (over > 0) overruns.push({ breakIndex: input.breakIndex, minutes: over });
  }
  return overruns;
}

/**
 * Garde la rotation et recalcule toutes les rencontres de rupture (formats,
 * horaires de passage) à partir du déroulé courant. Seules les catégories
 * qui jouent le jour du bloc y participent.
 */
export function rebuildRuptures(
  draft: ScheduleDraft,
  teams: TeamRef[],
): { draft: ScheduleDraft; overruns: RuptureOverrun[] } {
  const rotation = draft.matches.filter((m) => m.phase === "rotation");
  const inputs = ruptureInputs(draft, teams);
  const ruptures = inputs.flatMap((input) => buildRuptureMatches(input));
  return { draft: { ...draft, matches: [...rotation, ...ruptures] }, overruns: overrunsOf(inputs) };
}

export type GenerateRequest = {
  /** Réglages, jours et blocs ; les rencontres éventuelles sont remplacées. */
  draft: ScheduleDraft;
  /** Équipes à planifier (voir schedulableTeams). */
  teams: TeamRef[];
  workshops: WorkshopRef[];
  effort?: number;
  timeBudgetMs?: number;
};

export type GenerateResult = {
  matches: PlannedMatch[];
  quality: QualityReport;
  capacity: { restingPerRound: number; workshopsUnreachable: boolean };
  /** La recherche a été interrompue par la limite de temps : résultat partiel. */
  truncated: boolean;
  ruptureOverruns: RuptureOverrun[];
};

/** Rotation puis ruptures. Lève NO_ROTATION_WORKSHOP s'il y a des tours sans atelier en rotation. */
export function generateSchedule(req: GenerateRequest): GenerateResult {
  const rounds = roundsOf(req.draft);
  const base = {
    rounds,
    teams: req.teams,
    workshops: req.workshops,
    oddTeamMode: req.draft.settings.oddTeamMode,
  };
  let rotation: PlannedMatch[] = [];
  let truncated = false;
  if (rounds.length > 0) {
    const result = generateRotation({
      ...base,
      seed: req.draft.settings.seed,
      ...(req.effort !== undefined ? { effort: req.effort } : {}),
      ...(req.timeBudgetMs !== undefined ? { timeBudgetMs: req.timeBudgetMs } : {}),
    });
    rotation = result.matches;
    truncated = result.truncated;
  }
  const { draft, overruns } = rebuildRuptures({ ...req.draft, matches: rotation }, req.teams);
  return {
    matches: draft.matches,
    quality: evaluateRotation(rotation, base),
    capacity: rounds.length > 0 ? capacityNotice(base) : { restingPerRound: 0, workshopsUnreachable: false },
    truncated,
    ruptureOverruns: overruns,
  };
}

/**
 * Blocs dans l'ordre du déroulé (jour, tour, ordre d'affichage), ordre
 * renuméroté 0..n−1 et tour ramené dans la journée du bloc (r0..r1).
 * L'indice d'un bloc dans le tableau (breakIndex) suit donc l'ordre affiché.
 */
export function normalizeBreaks(days: ScheduleDay[], breaks: ScheduleBreak[]): ScheduleBreak[] {
  return normalizeBreaksWithOrder(days, breaks).breaks;
}

/** Comme normalizeBreaks, avec `order[k]` = indice d'origine du k-ième bloc trié. */
export function normalizeBreaksWithOrder(
  days: ScheduleDay[],
  breaks: ScheduleBreak[],
): { breaks: ScheduleBreak[]; order: number[] } {
  const ranges = dayRoundRanges(days);
  const sorted = breaks
    .map((b, i) => {
      const range = ranges.get(b.dayIndex);
      const afterRound = range ? Math.min(range.r1, Math.max(range.r0, b.afterRound)) : b.afterRound;
      return { b: { ...b, afterRound }, i };
    })
    .sort(
      (x, y) =>
        x.b.dayIndex - y.b.dayIndex || x.b.afterRound - y.b.afterRound || x.b.sortOrder - y.b.sortOrder || x.i - y.i,
    );
  return { breaks: sorted.map(({ b }, sortOrder) => ({ ...b, sortOrder })), order: sorted.map(({ i }) => i) };
}

/**
 * Change le nombre de tours d'un jour : chaque bloc garde sa place relative
 * dans sa journée (borné à la nouvelle fin), la rotation est vidée (à régénérer).
 */
export function setDayRoundCount(draft: ScheduleDraft, dayIndex: number, roundCount: number): ScheduleDraft {
  const before = dayRoundRanges(draft.days);
  const days = draft.days.map((d) => (d.dayIndex === dayIndex ? { ...d, roundCount: Math.max(0, roundCount) } : d));
  const after = dayRoundRanges(days);
  const breaks = draft.breaks.map((b) => {
    const old = before.get(b.dayIndex);
    const next = after.get(b.dayIndex);
    if (!old || !next) return b;
    const offset = Math.max(0, b.afterRound - old.r0);
    return { ...b, afterRound: next.r0 + Math.min(offset, next.r1 - next.r0) };
  });
  return { ...draft, days, breaks: normalizeBreaks(days, breaks), matches: [] };
}

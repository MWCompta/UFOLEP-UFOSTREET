/**
 * Génération du planning (rotation puis ruptures). Chargé uniquement par le
 * Web Worker (generate.worker.ts) : jamais côté serveur (limite de calcul de
 * Cloudflare), ni dans le paquet JavaScript de la page.
 */
import { capacityNotice } from "@/domain/schedule/capacity";
import { roundsOf } from "@/domain/schedule/conflicts";
import { generateRotation } from "@/domain/schedule/generator";
import { evaluateRotation, type QualityReport } from "@/domain/schedule/quality";
import type { PlannedMatch, ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { rebuildRuptures, type RuptureOverrun } from "./build";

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
  /** Coût de la rotation égal à son minorant : aucune meilleure rotation n'existe. */
  reachedLowerBound: boolean;
  ruptureOverruns: RuptureOverrun[];
};

export type GenerateRestRequest = GenerateRequest & {
  /** Premier tour recalculé (firstRecalculableRound) : les tours avant sont figés. */
  fromRound: number;
  /** Blocs dont les rencontres sont gardées telles quelles (frozenBreakIndexes). */
  frozenBreakIndexes: number[];
  /** Ateliers fermés : aucune rencontre à partir de `fromRound`, ni dans un bloc de rupture non figé. */
  closedWorkshopIds: string[];
};

const CALCULATED = new Set(["confirmed", "present"]);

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
  let reachedLowerBound = false;
  if (rounds.length > 0) {
    // avoidOpponents (adversaires à éviter) n'est jamais fourni par l'interface :
    // la rotation est générée en entier, sans paires imposées.
    const result = generateRotation({
      ...base,
      seed: req.draft.settings.seed,
      ...(req.effort !== undefined ? { effort: req.effort } : {}),
      ...(req.timeBudgetMs !== undefined ? { timeBudgetMs: req.timeBudgetMs } : {}),
    });
    rotation = result.matches;
    truncated = result.truncated;
    reachedLowerBound = result.reachedLowerBound;
  }
  const { draft, overruns } = rebuildRuptures({ ...req.draft, matches: rotation }, req.teams);
  return {
    matches: draft.matches,
    quality: evaluateRotation(rotation, base),
    capacity: rounds.length > 0 ? capacityNotice(base) : { restingPerRound: 0, workshopsUnreachable: false },
    truncated,
    reachedLowerBound,
    ruptureOverruns: overruns,
  };
}

/**
 * Recalcul de la suite du planning : garde telles quelles les rencontres de
 * rotation des tours < `fromRound` et celles des blocs figés, place les tours
 * suivants à partir de ce passé avec les seules équipes du calcul
 * (confirmées ou présentes) et les ateliers ouverts, puis reconstruit les
 * ruptures des autres blocs (vides si leur atelier a fermé). Avec `fromRound` = 1 et rien de figé, équivaut
 * à generateSchedule. Lève SCHEDULE_NOTHING_TO_RECALCULATE si tous les tours
 * sont passés, NO_ROTATION_WORKSHOP s'il ne reste aucun atelier ouvert.
 */
export function generateScheduleRest(req: GenerateRestRequest): GenerateResult {
  const allRounds = roundsOf(req.draft);
  if (req.fromRound > Math.max(1, allRounds.length)) throw new Error("SCHEDULE_NOTHING_TO_RECALCULATE");
  const past = allRounds.filter((r) => r.round < req.fromRound);
  const rounds = allRounds.filter((r) => r.round >= req.fromRound);
  const frozenBreaks = new Set(req.frozenBreakIndexes);
  const frozenRotation = req.draft.matches.filter((m) => m.phase === "rotation" && (m.round ?? 0) < req.fromRound);
  const frozenRuptures = req.draft.matches.filter(
    (m) => m.phase === "rupture" && m.breakIndex !== undefined && frozenBreaks.has(m.breakIndex),
  );
  const closed = new Set(req.closedWorkshopIds);
  const teams = req.teams.filter((t) => CALCULATED.has(t.status));
  const base = {
    rounds,
    teams,
    workshops: req.workshops.filter((w) => !closed.has(w.id)),
    oddTeamMode: req.draft.settings.oddTeamMode,
    history: { matches: frozenRotation, rounds: past },
  };
  let rotation: PlannedMatch[] = [];
  let truncated = false;
  let reachedLowerBound = false;
  if (rounds.length > 0) {
    const result = generateRotation({
      ...base,
      seed: req.draft.settings.seed,
      ...(req.effort !== undefined ? { effort: req.effort } : {}),
      ...(req.timeBudgetMs !== undefined ? { timeBudgetMs: req.timeBudgetMs } : {}),
    });
    rotation = result.matches;
    truncated = result.truncated;
    reachedLowerBound = result.reachedLowerBound;
  }
  const { draft, overruns } = rebuildRuptures({ ...req.draft, matches: [...frozenRotation, ...rotation] }, teams);
  // Bloc non figé dont l'atelier a fermé : plus aucune rencontre (le serveur les refuse).
  const rebuilt = draft.matches.filter(
    (m) =>
      m.phase === "rupture" &&
      (m.breakIndex === undefined || !frozenBreaks.has(m.breakIndex)) &&
      !closed.has(m.workshopId),
  );
  // Ruptures dans l'ordre des blocs (tri stable : l'ordre dans un bloc est gardé).
  const ruptures = [...rebuilt, ...frozenRuptures].sort((a, b) => (a.breakIndex ?? 0) - (b.breakIndex ?? 0));
  const wholeDay = { ...base, rounds: allRounds };
  return {
    matches: [...frozenRotation, ...rotation, ...ruptures],
    quality: evaluateRotation(rotation, base),
    capacity: allRounds.length > 0 ? capacityNotice(wholeDay) : { restingPerRound: 0, workshopsUnreachable: false },
    truncated,
    reachedLowerBound,
    ruptureOverruns: overruns.filter(
      (o) => !frozenBreaks.has(o.breakIndex) && !closed.has(req.draft.breaks[o.breakIndex]?.workshopId ?? ""),
    ),
  };
}

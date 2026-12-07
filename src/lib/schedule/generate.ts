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

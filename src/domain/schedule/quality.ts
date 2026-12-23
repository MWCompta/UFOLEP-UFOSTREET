import {
  categoriesOf,
  historyRounds,
  historyTeams,
  roundCategories,
  rotationWorkshops,
  TRIO_RULE_EXCLUDED,
  visitSegments,
  type RotationHistory,
  type RotationRound,
} from "./rotation-utils";
import type { PlannedMatch, TeamRef, WorkshopRef } from "./types";

export type QualityReport = {
  /** Rencontres en trop entre deux mêmes équipes (Σ (rencontres − 1)). */
  repeatedPairs: number;
  /** Passages min / max d'une équipe sur un atelier (par période de visites). */
  visitsMin: number;
  visitsMax: number;
  unvisited: { teamId: string; workshopId: string }[];
  /** Tours au repos min / max par équipe. */
  restsMin: number;
  restsMax: number;
  /** Plus grand nombre d'équipes au repos sur un même tour. */
  restsPerRound: number;
  hardViolations: string[];
};

type EvaluationInput = {
  rounds: RotationRound[];
  teams: TeamRef[];
  workshops: WorkshopRef[];
  /**
   * Passé figé (tours avant `rounds`) : compté dans les visites, les
   * adversaires et les repos de la journée, sans contrôle de ses rencontres.
   * Seules comptent les équipes de `teams` ; une équipe absente du passé
   * n'y a ni visite ni repos.
   */
  history?: RotationHistory;
};

const teamLabel = (t: TeamRef | undefined, id: string) =>
  t ? (t.number !== null ? `${t.name} (n° ${t.number})` : t.name) : id;

export function evaluateRotation(
  matches: PlannedMatch[],
  input: EvaluationInput,
): QualityReport {
  const hardViolations: string[] = [];
  const teamById = new Map(input.teams.map((t) => [t.id, t]));
  const workshops = rotationWorkshops(input.workshops);
  const workshopById = new Map(input.workshops.map((w) => [w.id, w]));
  const categories = categoriesOf(input.teams);
  const sizeByCategory = new Map<string, number>();
  for (const t of input.teams)
    sizeByCategory.set(
      t.categoryId,
      (sizeByCategory.get(t.categoryId) ?? 0) + 1,
    );

  // Tours de la journée : le passé figé (indices < past.length), puis `rounds`.
  const past = historyRounds(input.history);
  const allRounds = [...past, ...input.rounds];
  const presentInPast = historyTeams(input.history);
  const pastIndex = new Map(past.map((r, i) => [r.round, i]));
  const roundIndex = new Map(
    input.rounds.map((r, i) => [r.round, past.length + i]),
  );
  const segments = visitSegments(allRounds);
  const segmentCount = segments.length ? segments[segments.length - 1] + 1 : 0;

  // visits[seg] : teamId -> workshopId -> passages
  const visits = Array.from(
    { length: segmentCount },
    () => new Map<string, Map<string, number>>(),
  );
  const pairCount = new Map<string, number>();
  const playedIn = allRounds.map(() => new Set<string>());
  const workshopUsedIn = allRounds.map(() => new Set<string>());

  const count = (ri: number, workshopId: string, ids: string[]) => {
    for (const id of ids) {
      playedIn[ri].add(id);
      const byTeam = visits[segments[ri]];
      const perWorkshop = byTeam.get(id) ?? new Map<string, number>();
      perWorkshop.set(workshopId, (perWorkshop.get(workshopId) ?? 0) + 1);
      byTeam.set(id, perWorkshop);
    }
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const key =
          ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
        pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
      }
  };

  for (const m of input.history?.matches ?? []) {
    if (m.phase !== "rotation" || m.round === undefined) continue;
    const ri = pastIndex.get(m.round);
    if (ri === undefined) continue;
    count(
      ri,
      m.workshopId,
      m.teams.map((t) => t.teamId).filter((id) => teamById.has(id)),
    );
  }

  for (const m of matches) {
    if (m.phase !== "rotation" || m.round === undefined) continue;
    const ri = roundIndex.get(m.round);
    if (ri === undefined) {
      hardViolations.push(`Tour ${m.round} : tour inconnu`);
      continue;
    }
    const w = workshopById.get(m.workshopId);
    const wLabel = w?.label ?? m.workshopId;
    if (!w)
      hardViolations.push(
        `Tour ${m.round} : atelier inconnu (${m.workshopId})`,
      );
    else if (!w.inRotation)
      hardViolations.push(`Tour ${m.round} : ${wLabel} n'est pas en rotation`);
    if (!roundCategories(allRounds[ri], categories).includes(m.categoryId))
      hardViolations.push(
        `Tour ${m.round} : la catégorie de la rencontre sur ${wLabel} ne joue pas à ce tour`,
      );
    if (workshopUsedIn[ri].has(m.workshopId))
      hardViolations.push(
        `Tour ${m.round} : ${wLabel} accueille plusieurs rencontres`,
      );
    workshopUsedIn[ri].add(m.workshopId);
    if (m.teams.length < 2 || m.teams.length > 3)
      hardViolations.push(
        `Tour ${m.round} : rencontre à ${m.teams.length} équipe(s) sur ${wLabel}`,
      );
    if (m.teams.length === 3 && (!w || w.ruleType === TRIO_RULE_EXCLUDED))
      hardViolations.push(
        `Tour ${m.round} : rencontre à trois sur ${wLabel} (règle ${w?.ruleType ?? "inconnue"})`,
      );
    const ids = m.teams.map((t) => t.teamId);
    for (const id of ids)
      if (!teamById.has(id))
        hardViolations.push(
          `Tour ${m.round} : équipe inconnue (${id}) sur ${wLabel}`,
        );
    if (
      ids.some(
        (id) =>
          teamById.has(id) && teamById.get(id)!.categoryId !== m.categoryId,
      )
    )
      hardViolations.push(
        `Tour ${m.round} : rencontre entre catégories différentes sur ${wLabel}`,
      );
    for (const id of ids)
      if (playedIn[ri].has(id))
        hardViolations.push(
          `Tour ${m.round} : ${teamLabel(teamById.get(id), id)} joue plusieurs rencontres`,
        );
    count(ri, m.workshopId, ids);
  }

  let repeatedPairs = 0;
  for (const c of pairCount.values()) repeatedPairs += c - 1;

  // Visites et repos : seulement les équipes d'une catégorie d'au moins
  // deux équipes, sur les tours où leur catégorie joue et où elles sont là
  // (une équipe absente du passé n'arrive qu'aux tours de `rounds`).
  const schedulable = (t: TeamRef) =>
    (sizeByCategory.get(t.categoryId) ?? 0) >= 2;
  const presentAt = (t: TeamRef, ri: number) =>
    ri >= past.length || presentInPast.has(t.id);
  const unvisitedKeys = new Set<string>();
  const unvisited: QualityReport["unvisited"] = [];
  let visitsMin = Infinity;
  let visitsMax = -Infinity;
  const rests = new Map<string, number>();
  let restsPerRound = 0;

  for (let seg = 0; seg < segmentCount; seg++) {
    // Catégorie -> tour le plus tardif de la période où elle joue.
    const playingCategories = new Map<string, number>();
    allRounds.forEach((r, ri) => {
      if (segments[ri] === seg)
        for (const c of roundCategories(r, categories))
          playingCategories.set(c, ri);
    });
    for (const t of input.teams) {
      const last = playingCategories.get(t.categoryId);
      if (!schedulable(t) || last === undefined || !presentAt(t, last))
        continue;
      const perWorkshop = visits[seg].get(t.id);
      for (const w of workshops) {
        const v = perWorkshop?.get(w.id) ?? 0;
        visitsMin = Math.min(visitsMin, v);
        visitsMax = Math.max(visitsMax, v);
        const key = `${t.id}|${w.id}`;
        if (v === 0 && !unvisitedKeys.has(key)) {
          unvisitedKeys.add(key);
          unvisited.push({ teamId: t.id, workshopId: w.id });
        }
      }
    }
  }

  allRounds.forEach((r, ri) => {
    const playing = new Set(roundCategories(r, categories));
    let resting = 0;
    for (const t of input.teams) {
      if (!schedulable(t) || !playing.has(t.categoryId) || !presentAt(t, ri))
        continue;
      rests.set(t.id, rests.get(t.id) ?? 0);
      if (!playedIn[ri].has(t.id)) {
        resting++;
        rests.set(t.id, rests.get(t.id)! + 1);
      }
    }
    restsPerRound = Math.max(restsPerRound, resting);
  });
  const restValues = [...rests.values()];

  return {
    repeatedPairs,
    visitsMin: Number.isFinite(visitsMin) ? visitsMin : 0,
    visitsMax: Number.isFinite(visitsMax) ? visitsMax : 0,
    unvisited,
    restsMin: restValues.length ? Math.min(...restValues) : 0,
    restsMax: restValues.length ? Math.max(...restValues) : 0,
    restsPerRound,
    hardViolations,
  };
}

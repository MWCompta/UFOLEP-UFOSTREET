import type { PlannedMatch, TeamRef, WorkshopRef } from "./types";

export type RotationRound = {
  round: number;
  /** null = toutes les catégories jouent ce tour. */
  categoryIds: string[] | null;
  /** La contrainte (1) (visite de chaque atelier) recommence à ce tour. */
  resetVisits?: boolean;
};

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
};

export const TRIO_RULE_EXCLUDED = "versus";

/** Ateliers utilisés par la rotation. */
export function rotationWorkshops(workshops: WorkshopRef[]): WorkshopRef[] {
  return workshops.filter((w) => w.inRotation);
}

/** Catégories jouant un tour (null = toutes celles des équipes), sans doublon. */
export function roundCategories(
  round: RotationRound,
  allCategories: string[],
): string[] {
  if (round.categoryIds === null) return allCategories;
  return allCategories.filter((c) => round.categoryIds!.includes(c));
}

/** Catégories des équipes, dans l'ordre de première apparition. */
export function categoriesOf(teams: TeamRef[]): string[] {
  return [...new Set(teams.map((t) => t.categoryId))];
}

/** Index de période de visites de chaque tour (incrémenté à chaque resetVisits). */
export function visitSegments(rounds: RotationRound[]): number[] {
  let seg = 0;
  return rounds.map((r, i) => {
    if (i > 0 && r.resetVisits) seg++;
    return seg;
  });
}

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

  const roundIndex = new Map(input.rounds.map((r, i) => [r.round, i]));
  const segments = visitSegments(input.rounds);
  const segmentCount = segments.length ? segments[segments.length - 1] + 1 : 0;

  // visits[seg] : teamId -> workshopId -> passages
  const visits = Array.from(
    { length: segmentCount },
    () => new Map<string, Map<string, number>>(),
  );
  const pairCount = new Map<string, number>();
  const playedIn = input.rounds.map(() => new Set<string>());
  const workshopUsedIn = input.rounds.map(() => new Set<string>());

  for (const m of matches) {
    if (m.phase !== "rotation" || m.round === undefined) continue;
    const ri = roundIndex.get(m.round);
    if (ri === undefined) {
      hardViolations.push(`Tour ${m.round} : tour inconnu`);
      continue;
    }
    const w = workshopById.get(m.workshopId);
    const wLabel = w?.label ?? m.workshopId;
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
    if (ids.some((id) => teamById.get(id)?.categoryId !== m.categoryId))
      hardViolations.push(
        `Tour ${m.round} : rencontre entre catégories différentes sur ${wLabel}`,
      );
    for (const id of ids) {
      if (playedIn[ri].has(id))
        hardViolations.push(
          `Tour ${m.round} : ${teamLabel(teamById.get(id), id)} joue plusieurs rencontres`,
        );
      playedIn[ri].add(id);
      const byTeam = visits[segments[ri]];
      const perWorkshop = byTeam.get(id) ?? new Map<string, number>();
      perWorkshop.set(m.workshopId, (perWorkshop.get(m.workshopId) ?? 0) + 1);
      byTeam.set(id, perWorkshop);
    }
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const key =
          ids[i] < ids[j] ? `${ids[i]}|${ids[j]}` : `${ids[j]}|${ids[i]}`;
        pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
      }
  }

  let repeatedPairs = 0;
  for (const c of pairCount.values()) repeatedPairs += c - 1;

  // Visites et repos : seulement les équipes d'une catégorie d'au moins
  // deux équipes, sur les tours où leur catégorie joue.
  const schedulable = (t: TeamRef) =>
    (sizeByCategory.get(t.categoryId) ?? 0) >= 2;
  const unvisitedKeys = new Set<string>();
  const unvisited: QualityReport["unvisited"] = [];
  let visitsMin = Infinity;
  let visitsMax = -Infinity;
  const rests = new Map<string, number>();
  let restsPerRound = 0;

  for (let seg = 0; seg < segmentCount; seg++) {
    const playingCategories = new Set<string>();
    input.rounds.forEach((r, ri) => {
      if (segments[ri] === seg)
        for (const c of roundCategories(r, categories))
          playingCategories.add(c);
    });
    for (const t of input.teams) {
      if (!schedulable(t) || !playingCategories.has(t.categoryId)) continue;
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

  input.rounds.forEach((r, ri) => {
    const playing = new Set(roundCategories(r, categories));
    let resting = 0;
    for (const t of input.teams) {
      if (!schedulable(t) || !playing.has(t.categoryId)) continue;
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

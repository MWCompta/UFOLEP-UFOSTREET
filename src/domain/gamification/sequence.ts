/** Rencontres comptées par les défis, par équipe et dans l'ordre du déroulé (spec module 8 § 3 bis). */
import type { GamificationInput, GamificationResult, GamificationSnapshot } from "./types";

/** Position de la rencontre dans la timeline (tour ou pause de rupture) ; -1 si absente. */
export function slotIndex(
  snapshot: GamificationSnapshot,
  r: Pick<GamificationResult, "phase" | "round" | "breakIndex">,
): number {
  return snapshot.slots.findIndex((s) =>
    r.phase === "rotation"
      ? s.kind === "round" && s.round === r.round
      : s.kind === "break" && s.breakIndex === r.breakIndex,
  );
}

export const closedWorkshops = (input: GamificationInput) => new Set(input.live?.closedWorkshopIds ?? []);

/** Résultats hors ateliers fermés, dans l'ordre de la timeline (jamais l'ordre de saisie). */
export function countedResults(input: GamificationInput): GamificationResult[] {
  const closed = closedWorkshops(input);
  return input.results.results
    .filter((r) => !closed.has(r.workshopId))
    .map((r) => ({ r, slot: slotIndex(input.snapshot, r) }))
    .sort((a, b) => a.slot - b.slot)
    .map(({ r }) => r);
}

/** Rencontres comptées de l'équipe ; une rencontre où une équipe est forfait est ignorée. */
export function teamSequence(
  input: GamificationInput,
  teamId: string,
): { result: GamificationResult; mine: GamificationResult["teams"][number]; slot: number }[] {
  return countedResults(input).flatMap((result) => {
    const mine = result.teams.find((t) => t.teamId === teamId);
    if (!mine || result.teams.some((t) => t.forfeit)) return [];
    return [{ result, mine, slot: slotIndex(input.snapshot, result) }];
  });
}

type PlannedMatch = GamificationSnapshot["matches"][number];

const plannedMatches = (input: GamificationInput, teamId: string): PlannedMatch[] => {
  const closed = closedWorkshops(input);
  return input.snapshot.matches.filter((m) => !closed.has(m.workshopId) && m.teamIds.includes(teamId));
};

/** Rencontres prévues de l'équipe dans l'instantané, hors ateliers fermés. */
export function plannedCount(input: GamificationInput, teamId: string): number {
  return plannedMatches(input, teamId).length;
}

/**
 * La rencontre prévue a un résultat : même tour ou pause, même atelier, même
 * groupe, et au moins une de ses équipes (plusieurs rencontres d'une rupture
 * partagent le reste). Forfaits compris. Les résultats comptés ne sont
 * calculés qu'une fois, pour les appels en boucle.
 */
export function resultMatcher(input: GamificationInput): (planned: PlannedMatch) => boolean {
  const counted = countedResults(input);
  return (planned) =>
    counted.some(
      (r) =>
        r.phase === planned.phase &&
        r.round === planned.round &&
        r.breakIndex === planned.breakIndex &&
        r.workshopId === planned.workshopId &&
        r.groupId === planned.groupId &&
        r.teams.some((t) => planned.teamIds.includes(t.teamId)),
    );
}

export function hasResultFor(input: GamificationInput, planned: PlannedMatch): boolean {
  return resultMatcher(input)(planned);
}

/**
 * Tournoi clos, ou chaque rencontre prévue de l'équipe a son résultat. Les
 * rencontres libres (hors planning) n'en remplacent aucune.
 */
export function teamFinished(input: GamificationInput, teamId: string): boolean {
  if (input.closed) return true;
  return plannedMatches(input, teamId).every((m) => hasResultFor(input, { ...m, teamIds: [teamId] }));
}

/**
 * `teamSequence` où chaque trou vaut `null` : rencontre prévue avant la dernière
 * saisie de l'équipe et encore sans résultat (issue inconnue, à ne pas confondre
 * avec « sans issue »). Tournoi clos : on évalue sur ce qui a été joué, sans trou.
 */
export function teamTimeline(
  input: GamificationInput,
  teamId: string,
): (ReturnType<typeof teamSequence>[number] | null)[] {
  const entered = teamSequence(input, teamId);
  if (input.closed) return entered;
  const latest = Math.max(
    -1,
    ...countedResults(input)
      .filter((r) => r.teams.some((t) => t.teamId === teamId))
      .map((r) => slotIndex(input.snapshot, r)),
  );
  const gaps = plannedMatches(input, teamId)
    .map((m) => ({ m, slot: slotIndex(input.snapshot, m) }))
    .filter(({ m, slot }) => slot < latest && !hasResultFor(input, { ...m, teamIds: [teamId] }));
  return [...entered, ...gaps.map(({ slot }) => ({ slot, entry: null }))]
    .sort((a, b) => a.slot - b.slot)
    .map((e) => ("entry" in e ? null : e));
}

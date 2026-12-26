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

const closedWorkshops = (input: GamificationInput) => new Set(input.live?.closedWorkshopIds ?? []);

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

/** Rencontres prévues de l'équipe dans l'instantané, hors ateliers fermés. */
export function plannedCount(input: GamificationInput, teamId: string): number {
  const closed = closedWorkshops(input);
  return input.snapshot.matches.filter((m) => !closed.has(m.workshopId) && m.teamIds.includes(teamId)).length;
}

/** Tournoi clos, ou toutes les rencontres prévues de l'équipe ont un résultat (forfaits compris). */
export function teamFinished(input: GamificationInput, teamId: string): boolean {
  if (input.closed) return true;
  const entered = countedResults(input).filter((r) => r.teams.some((t) => t.teamId === teamId));
  return entered.length >= plannedCount(input, teamId);
}

/** Défis collectifs du tournoi et barre d'avancement (spec module 8 § 6). */
import { delaySeconds } from "@/domain/live/shift";
import { suspense } from "./history";
import { closedWorkshops, countedResults, resultMatcher, teamSequence } from "./sequence";
import type {
  ChallengeState,
  CollectiveCode,
  CollectiveState,
  GamificationInput,
  GamificationSlot,
} from "./types";

const MAX_DELAY_SECONDS = 900;

/** Rencontres prévues de l'instantané (hors ateliers fermés), et celles qui ont leur résultat. */
export function progress(input: GamificationInput): { played: number; planned: number } {
  const closed = closedWorkshops(input);
  const planned = input.snapshot.matches.filter((m) => !closed.has(m.workshopId));
  return { played: planned.filter(resultMatcher(input)).length, planned: planned.length };
}

/** Plus rien à jouer : tournoi clos, ou toutes les rencontres prévues ont leur résultat. */
function allPlayed(input: GamificationInput): boolean {
  if (input.closed) return true;
  const { played, planned } = progress(input);
  return planned > 0 && played === planned;
}

function personneBanc(input: GamificationInput): ChallengeState {
  const teams = input.snapshot.teams.filter((t) => {
    const status = input.results.teamStatus[t.teamId];
    return status && status !== "forfeit";
  });
  const everyoneWon =
    teams.length > 0 && teams.every((t) => teamSequence(input, t.teamId).some((m) => m.mine.outcome === "win"));
  if (everyoneWon) return "won";
  return allPlayed(input) ? "failed" : "pending";
}

function zeroForfait(input: GamificationInput): ChallengeState {
  const forfeit =
    Object.values(input.results.teamStatus).includes("forfeit") ||
    countedResults(input).some((r) => r.teams.some((t) => t.forfeit));
  if (forfeit) return "failed";
  return allPlayed(input) ? "won" : "pending";
}

/** Dernier tour de chaque jour, dans l'ordre du déroulé. */
function lastRounds(input: GamificationInput): GamificationSlot[] {
  const byDay = new Map<number, GamificationSlot>();
  for (const slot of input.snapshot.slots) if (slot.kind === "round") byDay.set(slot.dayIndex, slot);
  return [...byDay.values()];
}

/**
 * Retard du jour au lancement de son dernier tour : le relevé pris à ce moment,
 * sinon (données antérieures au relevé) le retard du jour applicable à l'horaire prévu.
 */
function launchDelay(input: GamificationInput, slot: GamificationSlot): number {
  const recorded = input.launchDelays?.find((d) => d.dayIndex === slot.dayIndex && d.round === slot.round);
  return recorded ? recorded.seconds : delaySeconds(slot.start, slot.dayIndex, input.live?.delays ?? []);
}

/** Somme des retards au lancement du dernier tour de chaque jour ; une avance ne compense rien. */
function dansLesTemps(input: GamificationInput): CollectiveState {
  const rounds = lastRounds(input);
  const launched = (slot: GamificationSlot) =>
    input.live?.launched.some((l) => l.kind === "round" && l.dayIndex === slot.dayIndex && l.round === slot.round);
  // Un tour jamais lancé n'a pas été chronométré : clos, le défi n'était pas mesurable.
  if (rounds.length === 0 || !rounds.every(launched)) return input.closed ? "not_offered" : "pending";
  const total = rounds.reduce((sum, s) => sum + Math.max(0, launchDelay(input, s)), 0);
  return total <= MAX_DELAY_SECONDS ? "won" : "failed";
}

/** La liste figée ne sert qu'à juger le défi : un changement le fait seulement rater (spec § 6.1). */
function tousPresents(input: GamificationInput): CollectiveState {
  const { presence } = input;
  if (!presence?.freeze) return "not_offered";
  const frozen = new Set(presence.freeze.teamIds);
  const retained = Object.entries(input.results.teamStatus)
    .filter(([, status]) => status === "confirmed" || status === "present")
    .map(([teamId]) => teamId);
  const changed = retained.length !== frozen.size || retained.some((id) => !frozen.has(id));
  if (changed || presence.checks.some((c) => !c.ok)) return "failed";
  const days = lastRounds(input).map((s) => s.dayIndex);
  const checked = days.length > 0 && days.every((day) => presence.checks.some((c) => c.dayIndex === day));
  if (checked) return "won";
  return input.closed ? "failed" : "pending";
}

export function collectiveChallenges(input: GamificationInput): { code: CollectiveCode; state: CollectiveState }[] {
  return [
    { code: "personne_banc", state: personneBanc(input) },
    { code: "zero_forfait", state: zeroForfait(input) },
    { code: "dans_les_temps", state: dansLesTemps(input) },
    { code: "tous_presents", state: tousPresents(input) },
    { code: "suspense", state: suspense(input) },
  ];
}

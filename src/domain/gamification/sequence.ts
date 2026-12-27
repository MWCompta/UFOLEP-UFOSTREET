/** Rencontres comptées par les défis, par équipe et dans l'ordre du déroulé (spec module 8 § 3 bis). */
import type { GamificationInput, GamificationResult, GamificationSnapshot } from "./types";

type SlotRef = Pick<GamificationResult, "phase" | "round" | "breakIndex">;
type PlannedMatch = GamificationSnapshot["matches"][number];
type SequenceEntry = { result: GamificationResult; mine: GamificationResult["teams"][number]; slot: number };

const slotKey = (r: SlotRef) => (r.phase === "rotation" ? `r${r.round}` : `b${r.breakIndex}`);

/**
 * Index des créneaux, calculé une fois par timeline : les défis appellent
 * `slotIndex` en boucle (par équipe, par tour, par rencontre prévue).
 */
const slotIndexes = new WeakMap<GamificationSnapshot["slots"], { length: number; byKey: Map<string, number> }>();

/** Position de la rencontre dans la timeline (tour ou pause de rupture) ; -1 si absente. */
export function slotIndex(snapshot: GamificationSnapshot, r: SlotRef): number {
  let cached = slotIndexes.get(snapshot.slots);
  if (!cached || cached.length !== snapshot.slots.length) {
    const byKey = new Map<string, number>();
    snapshot.slots.forEach((s, i) => {
      const key = s.kind === "round" ? `r${s.round}` : `b${s.breakIndex}`;
      if (!byKey.has(key)) byKey.set(key, i);
    });
    cached = { length: snapshot.slots.length, byKey };
    slotIndexes.set(snapshot.slots, cached);
  }
  return cached.byKey.get(slotKey(r)) ?? -1;
}

export const closedWorkshops = (input: GamificationInput) => new Set(input.live?.closedWorkshopIds ?? []);

/** Résultat d'une rencontre pour une équipe : même tour ou pause, atelier et groupe. */
const resultKey = (m: SlotRef & Pick<GamificationResult, "workshopId" | "groupId">, teamId: string) =>
  `${m.phase}|${m.round}|${m.breakIndex}|${m.workshopId}|${m.groupId}|${teamId}`;

/** Ce qui est dérivé une fois par entrée, au lieu d'être refiltré et retrié à chaque appel. */
type Index = {
  counted: GamificationResult[];
  sequences: Map<string, SequenceEntry[]>;
  /** Dernier créneau où l'équipe a une rencontre comptée, forfaits compris. */
  latestSlot: Map<string, number>;
  resultKeys: Set<string>;
  planned: Map<string, PlannedMatch[]>;
};

/**
 * Données lues par l'index : s'il en change une (référence ou longueur, comme
 * dans les tests qui modifient une entrée), l'index est recalculé.
 */
const sourcesOf = (input: GamificationInput): unknown[] => [
  input.snapshot,
  input.snapshot.slots,
  input.snapshot.slots.length,
  input.snapshot.matches,
  input.snapshot.matches.length,
  input.results,
  input.results.results,
  input.results.results.length,
  input.live,
  input.live?.closedWorkshopIds,
  input.live?.closedWorkshopIds?.length,
];

const indexes = new WeakMap<GamificationInput, { sources: unknown[]; index: Index }>();

function buildIndex(input: GamificationInput): Index {
  const closed = closedWorkshops(input);
  const counted = input.results.results
    .filter((r) => !closed.has(r.workshopId))
    .map((r) => ({ r, slot: slotIndex(input.snapshot, r) }))
    .sort((a, b) => a.slot - b.slot);

  const sequences = new Map<string, SequenceEntry[]>();
  const latestSlot = new Map<string, number>();
  const resultKeys = new Set<string>();
  for (const { r: result, slot } of counted) {
    const forfeit = result.teams.some((t) => t.forfeit);
    const seen = new Set<string>();
    for (const mine of result.teams) {
      resultKeys.add(resultKey(result, mine.teamId));
      // Première ligne de l'équipe seulement, comme un `find`.
      if (seen.has(mine.teamId)) continue;
      seen.add(mine.teamId);
      latestSlot.set(mine.teamId, Math.max(latestSlot.get(mine.teamId) ?? -1, slot));
      if (forfeit) continue;
      if (!sequences.has(mine.teamId)) sequences.set(mine.teamId, []);
      sequences.get(mine.teamId)!.push({ result, mine, slot });
    }
  }

  const planned = new Map<string, PlannedMatch[]>();
  for (const m of input.snapshot.matches) {
    if (closed.has(m.workshopId)) continue;
    for (const teamId of new Set(m.teamIds)) {
      if (!planned.has(teamId)) planned.set(teamId, []);
      planned.get(teamId)!.push(m);
    }
  }
  return { counted: counted.map(({ r }) => r), sequences, latestSlot, resultKeys, planned };
}

function indexOf(input: GamificationInput): Index {
  const sources = sourcesOf(input);
  const cached = indexes.get(input);
  if (cached && cached.sources.every((s, i) => s === sources[i])) return cached.index;
  const index = buildIndex(input);
  indexes.set(input, { sources, index });
  return index;
}

/** Résultats hors ateliers fermés, dans l'ordre de la timeline (jamais l'ordre de saisie). */
export function countedResults(input: GamificationInput): GamificationResult[] {
  return indexOf(input).counted.slice();
}

/** Rencontres comptées de l'équipe ; une rencontre où une équipe est forfait est ignorée. */
export function teamSequence(input: GamificationInput, teamId: string): SequenceEntry[] {
  return (indexOf(input).sequences.get(teamId) ?? []).slice();
}

const plannedMatches = (input: GamificationInput, teamId: string): PlannedMatch[] =>
  indexOf(input).planned.get(teamId) ?? [];

/** Rencontres prévues de l'équipe dans l'instantané, hors ateliers fermés. */
export function plannedCount(input: GamificationInput, teamId: string): number {
  return plannedMatches(input, teamId).length;
}

/**
 * La rencontre prévue a un résultat : même tour ou pause, même atelier, même
 * groupe, et au moins une de ses équipes (plusieurs rencontres d'une rupture
 * partagent le reste). Forfaits compris.
 */
export function resultMatcher(input: GamificationInput): (planned: PlannedMatch) => boolean {
  const { resultKeys } = indexOf(input);
  return (planned) => planned.teamIds.some((teamId) => resultKeys.has(resultKey(planned, teamId)));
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
  const { resultKeys } = indexOf(input);
  return plannedMatches(input, teamId).every((m) => resultKeys.has(resultKey(m, teamId)));
}

/**
 * `teamSequence` où chaque trou vaut `null` : rencontre prévue avant la dernière
 * saisie de l'équipe et encore sans résultat (issue inconnue, à ne pas confondre
 * avec « sans issue »). Tournoi clos : on évalue sur ce qui a été joué, sans trou.
 */
export function teamTimeline(
  input: GamificationInput,
  teamId: string,
): (SequenceEntry | null)[] {
  const entered = teamSequence(input, teamId);
  if (input.closed) return entered;
  const { latestSlot, resultKeys } = indexOf(input);
  const latest = latestSlot.get(teamId) ?? -1;
  const gaps = plannedMatches(input, teamId)
    .map((m) => ({ m, slot: slotIndex(input.snapshot, m) }))
    .filter(({ m, slot }) => slot < latest && !resultKeys.has(resultKey(m, teamId)));
  return [...entered, ...gaps.map(({ slot }) => ({ slot, entry: null }))]
    .sort((a, b) => a.slot - b.slot)
    .map((e) => ("entry" in e ? null : e));
}

import {
  capacityNotice,
  categoryLoads,
  plan,
  type CapacityInput,
  type Plan,
} from "./capacity";
import { hungarian } from "./hungarian";
import { evaluateRotation } from "./quality";
import { createRng, randomInt, shuffle } from "./random";
import {
  historyRounds,
  historyTeams,
  roundCategories,
  TRIO_RULE_EXCLUDED,
  visitSegments,
  type RotationHistory,
} from "./rotation-utils";
import type { PlannedMatch } from "./types";

export { capacityNotice };
export type { RotationHistory };

export type RotationInput = CapacityInput & {
  /** Paires d'équipes à ne pas faire se rencontrer (si possible). */
  avoidOpponents?: [string, string][];
  seed: number;
  /**
   * Multiplicateur des budgets d'itérations (défaut 1) : plus d'effort,
   * meilleure chance d'atteindre l'optimum, calcul plus long.
   */
  effort?: number;
  /** Coupure de sécurité en millisecondes (voir RotationResult.truncated). */
  timeBudgetMs?: number;
  /**
   * Passé figé (recalcul de la suite) : `rounds` ne contient alors que les
   * tours à placer. Le coût compte la journée entière, passé compris.
   */
  history?: RotationHistory;
};

/**
 * Coupure de sécurité seulement : l'arrêt normal repose sur des budgets
 * d'itérations, pour qu'une même graine donne toujours le même résultat.
 */
const DEFAULT_TIME_BUDGET_MS = 10_000;

/*
 * Critères, du plus grave au moins grave : [ateliers non visités, écart de
 * passages > 1, adversaires à éviter qui se rencontrent, adversaires
 * répétés, écart de repos > 1 dans une catégorie]. Les contraintes dures
 * (une rencontre par équipe / par atelier et par tour, pas de rencontre
 * mixte, rencontre à trois hors atelier « versus ») sont garanties par la
 * construction et par les mouvements : elles n'entrent pas dans le coût.
 *
 * La meilleure solution est retenue selon l'ordre lexicographique
 * (LEX_WEIGHTS) : il est exact tant que chaque critère reste sous 1000
 * unités (1000 répétitions, 1000 couples équipe-atelier non visités…),
 * et le total reste un entier exact (< 2^53) tant que les ateliers non
 * visités restent sous 9000. Le recuit simulé suit des poids modérés
 * (SEARCH_WEIGHTS) qui lui permettent de dégrader un critère pour en
 * débloquer un autre.
 */
const LEX_WEIGHTS = [1e12, 1e9, 1e6, 1e3, 1] as const;
const SEARCH_WEIGHTS = [4, 4, 3, 1, 1] as const;
const VISIT_UNIT = 2 ** 24; // codage : ateliers non visités × unité + écart

const TEMPERATURE_START = 2;
const TEMPERATURE_END = 0.05;
const COOLING_CYCLE = 150_000; // itérations par cycle de refroidissement
const COMPENSATED_SHARE = 0.7; // part des échanges d'équipes composés
/** Bruit de la réaffectation optimale des ateliers d'un tour. */
const REASSIGN_NOISE = 2.5;
/*
 * Budgets d'itérations (réaffectations de tour ou mouvements du recuit),
 * pour un problème de référence de REFERENCE_PLACEMENTS places
 * équipe × tour ; ils sont proportionnels à la taille du problème (facteur
 * borné à [1/2, 4]). Une phase s'arrête après IDLE itérations sans
 * progrès, et au plus après MAX itérations.
 */
const REFERENCE_PLACEMENTS = 128;
const REASSIGN_IDLE_QUICK = 15_000;
const REASSIGN_MAX_QUICK = 30_000;
const REASSIGN_IDLE_BEFORE_ANNEAL = 5_000;
const REASSIGN_MAX_BEFORE_ANNEAL = 15_000;
const ANNEAL_MAX = 250_000;
/**
 * Plancher du recuit hors minorant réputé atteignable : les petits
 * problèmes (facteur de taille 1/2) gardent un budget suffisant.
 */
const ANNEAL_FLOOR = 300_000;
/**
 * Budget total de l'escalade (itérations de recuit, effort 1) :
 * min(ESCALATION_CAP / s², ESCALATION_PER_PLACEMENT × places²), où s est
 * le facteur de taille. Il décroît pour les grands problèmes (chaque
 * itération y coûte plus cher, et un minorant inatteignable y épuiserait
 * le budget en vain) comme pour les tout petits (minorant souvent
 * inatteignable, peu de configurations). Mesures (effort 1) : 16×8×15
 * ≤ 2,5 s, 20×10×19 ≤ 3 s, 4×3×3 ≈ 0,2 s ; 12×8 garde son budget.
 */
const ESCALATION_CAP = 1_500_000;
const ESCALATION_PER_PLACEMENT = 290;
/**
 * Essais ; chacun repart d'une construction tirée au hasard.
 * - Minorant réputé atteignable (voir lowerBoundPresumedTight) :
 *   QUICK_ATTEMPTS essais rapides (réaffectations d'ateliers seules,
 *   souvent suffisantes quand tours = ateliers), TIGHT_ANNEAL_ATTEMPTS
 *   essais avec recuit, puis l'escalade : un essai par facteur, budgets
 *   multipliés, jusqu'à atteindre le minorant.
 * - Sinon : ANNEAL_ATTEMPTS essais avec recuit, précédés pour les petits
 *   problèmes (au plus SMALL_PLACEMENTS places) des QUICK_ATTEMPTS essais
 *   rapides : peu coûteux à cette taille, ils trouvent souvent l'optimum
 *   (8 × 8 : minorant atteint sur 40 graines sur 40).
 */
const QUICK_ATTEMPTS = 2;
const TIGHT_ANNEAL_ATTEMPTS = 2;
const ESCALATION_FACTORS = [2, 2, 2, 4, 4];
const ANNEAL_ATTEMPTS = 4;
const SMALL_PLACEMENTS = 64;
/** Effort minimal (un effort nul ou négatif désactiverait la recherche). */
const MIN_EFFORT = 0.1;

/** Une catégorie sur un tour : équipes rangées par rencontre, puis au repos. */
type Slot = {
  round: number; // index dans input.rounds
  indexInRound: number;
  category: number;
  teams: Int32Array; // index d'équipes
  sizes: number[]; // taille de chaque rencontre
  groupOf: Int32Array; // position -> n° de rencontre, -1 = repos
  /** Première position de chaque rencontre (positions contiguës). */
  groupStart: Int32Array;
  workshopOf: Int32Array; // n° de rencontre -> atelier
  /** Équipe -> position dans `teams` (-1 = hors catégorie). */
  positionOf: Int32Array;
};

/** Identifie une rencontre dans un tour : indexInRound * MAX_GROUPS + n°. */
const MAX_GROUPS = 1 << 12;

type Attempt = { cost: number; matches: PlannedMatch[]; truncated: boolean };

export type RotationResult = {
  matches: PlannedMatch[];
  /**
   * La coupure de sécurité (timeBudgetMs) a interrompu la recherche : le
   * résultat dépend alors de la vitesse de l'appareil (non reproductible).
   */
  truncated: boolean;
  /** Le coût minimal calculable a été atteint (résultat optimal). */
  reachedLowerBound: boolean;
};

export function generateRotation(input: RotationInput): RotationResult {
  const planned = plan(input);
  if (planned.workshops.length === 0) throw new Error("NO_ROTATION_WORKSHOP");
  const past = pastCounts(input, planned);
  // Périodes de visites numérotées sur la journée entière (passé compris).
  const p: Plan = { ...planned, segments: past.segments };
  const rng = createRng(input.seed);
  const deadline = Date.now() + (input.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS);
  const lowerBound = costLowerBound(p, past, input.teams);
  const loads = categoryLoads(p);
  // Places équipe × tour des catégories d'au moins deux équipes.
  const placements =
    loads.placements.reduce((sum, l) => sum + l.placed, 0) +
    loads.restingPerRound.reduce((sum, r) => sum + r, 0);
  const effort = Number.isFinite(input.effort) ? input.effort! : 1;
  const scale =
    Math.min(4, Math.max(0.5, placements / REFERENCE_PLACEMENTS)) *
    Math.max(MIN_EFFORT, effort);
  let best: Attempt | null = null;
  let truncated = false;
  const effortFactor = Math.max(MIN_EFFORT, effort);
  const sizeScale = scale / effortFactor;
  const tight = lowerBoundPresumedTight(input, p);
  const annealBase =
    (tight
      ? ANNEAL_MAX * sizeScale
      : Math.max(ANNEAL_FLOOR, ANNEAL_MAX * sizeScale)) * effortFactor;
  let escalationLeft =
    Math.min(
      ESCALATION_CAP / (sizeScale * sizeScale),
      ESCALATION_PER_PLACEMENT * placements * placements,
    ) * effortFactor;
  const attempt = (withAnnealing: boolean, factor = 1) => {
    let annealIterations = annealBase * factor;
    if (factor > 1) {
      annealIterations = Math.min(annealIterations, escalationLeft);
      escalationLeft -= annealIterations;
    }
    const result = solveOnce(input, p, past, rng, {
      deadline,
      lowerBound,
      withAnnealing,
      // Essais rapides : budget plafonné à celui du problème de référence.
      scale: withAnnealing
        ? (scale * annealIterations) / annealBase
        : Math.min(sizeScale, 1) * effortFactor,
      annealIterations: Math.round(annealIterations),
    });
    truncated ||= result.truncated;
    if (!best || result.cost < best.cost) best = result;
    return best.cost <= lowerBound || truncated;
  };
  const schedule: { withAnnealing: boolean; factor: number }[] = tight
    ? [
        ...Array(QUICK_ATTEMPTS).fill({ withAnnealing: false, factor: 1 }),
        ...Array(TIGHT_ANNEAL_ATTEMPTS).fill({
          withAnnealing: true,
          factor: 1,
        }),
        ...ESCALATION_FACTORS.map((factor) => ({
          withAnnealing: true,
          factor,
        })),
      ]
    : [
        ...Array(placements <= SMALL_PLACEMENTS ? QUICK_ATTEMPTS : 0).fill({
          withAnnealing: false,
          factor: 1,
        }),
        ...Array(ANNEAL_ATTEMPTS).fill({ withAnnealing: true, factor: 1 }),
      ];
  for (const step of schedule) {
    if (step.factor > 1 && escalationLeft <= 0) break;
    if (attempt(step.withAnnealing, step.factor)) break;
  }
  const workshopOrder = new Map(p.workshops.map((w, i) => [w.id, i]));
  const matches = best!.matches.sort(
    (a, b) =>
      a.round! - b.round! ||
      workshopOrder.get(a.workshopId)! - workshopOrder.get(b.workshopId)!,
  );
  if (evaluateRotation(matches, input).hardViolations.length)
    throw new Error("GENERATOR_INVARIANT");
  return {
    matches,
    truncated,
    reachedLowerBound: best!.cost <= lowerBound,
  };
}

/**
 * Cas où le minorant est réputé atteignable (plans de Howell, cas
 * Lunéville) : pas d'adversaires à éviter, une seule catégorie par tour,
 * effectif pair, aucune équipe au repos et pas plus de n − 1 tours par
 * catégorie. Ailleurs, le minorant est souvent inatteignable et l'escalade
 * ne ferait que rallonger le calcul.
 */
function lowerBoundPresumedTight(input: RotationInput, p: Plan): boolean {
  if (input.avoidOpponents?.length) return false;
  if (input.history?.matches.length) return false;
  const roundsPlayed = new Map<string, number>();
  for (const alloc of p.allocations) {
    const playing = alloc.filter(
      (a) => p.teamsByCategory.get(a.categoryId)!.length >= 2,
    );
    if (playing.length > 1) return false;
    for (const a of playing) {
      const size = p.teamsByCategory.get(a.categoryId)!.length;
      if (size % 2 === 1 || a.matches * 2 !== size) return false;
      const played = (roundsPlayed.get(a.categoryId) ?? 0) + 1;
      if (played > size - 1) return false;
      roundsPlayed.set(a.categoryId, played);
    }
  }
  return true;
}

/**
 * Compteurs du passé figé, point de départ du coût : passages par période
 * de visites, paires d'adversaires, repos. Tableaux vides sans passé.
 * `segments` : période de visites de chaque tour à placer, numérotée sur la
 * journée entière (passé compris).
 */
type PastCounts = {
  segments: number[];
  segmentCount: number;
  visits: Int32Array; // [période][équipe][atelier]
  pairs: Int32Array; // [équipe min][équipe max]
  rests: Int32Array;
};

function pastCounts(input: RotationInput, p: Plan): PastCounts {
  const N = input.teams.length;
  const W = p.workshops.length;
  const rounds = historyRounds(input.history);
  const all = visitSegments([...rounds, ...input.rounds]);
  const segmentCount = all.length ? all[all.length - 1] + 1 : 0;
  const counts: PastCounts = {
    segments: all.slice(rounds.length),
    segmentCount,
    visits: new Int32Array(segmentCount * N * W),
    pairs: new Int32Array(N * N),
    rests: new Int32Array(N),
  };
  if (!rounds.length) return counts;
  const teamIndex = new Map(input.teams.map((t, i) => [t.id, i]));
  const workshopIndex = new Map(p.workshops.map((w, i) => [w.id, i]));
  const roundIndex = new Map(rounds.map((r, i) => [r.round, i]));
  const played = rounds.map(() => new Set<number>());
  for (const m of input.history!.matches) {
    if (m.phase !== "rotation" || m.round === undefined) continue;
    const ri = roundIndex.get(m.round);
    if (ri === undefined) continue;
    // Équipes forfait (absentes de input.teams) : ignorées.
    const ids = m.teams
      .map((t) => teamIndex.get(t.teamId))
      .filter((t): t is number => t !== undefined);
    const w = workshopIndex.get(m.workshopId); // atelier fermé : ignoré
    for (let i = 0; i < ids.length; i++) {
      played[ri].add(ids[i]);
      if (w !== undefined) counts.visits[(all[ri] * N + ids[i]) * W + w]++;
      for (let j = i + 1; j < ids.length; j++)
        counts.pairs[
          Math.min(ids[i], ids[j]) * N + Math.max(ids[i], ids[j])
        ]++;
    }
  }
  // Repos : tours où la catégorie jouait, pour les équipes déjà là.
  const present = historyTeams(input.history);
  rounds.forEach((r, ri) => {
    for (const c of roundCategories(r, p.categories)) {
      const members = p.teamsByCategory.get(c)!;
      if (members.length < 2) continue;
      for (const t of members) {
        const i = teamIndex.get(t.id)!;
        if (present.has(t.id) && !played[ri].has(i)) counts.rests[i]++;
      }
    }
  });
  return counts;
}

/**
 * Minorant du coût (LEX_WEIGHTS) : ateliers forcément non visités faute de
 * passages, adversaires forcément répétés faute d'adversaires différents.
 * La recherche s'arrête dès qu'elle l'atteint.
 *
 * Avec un passé figé : par période et par catégorie, il manque à chaque
 * équipe au moins (ateliers non visités au passé − tours restants), et à
 * l'ensemble au moins (ateliers non visités au passé − places restantes).
 * Une équipe arrivée tard n'est donc comptée que pour les ateliers qu'elle
 * ne peut plus visiter. Les répétitions du passé sont acquises, et la suite
 * en ajoute au moins (rencontres restantes − paires jamais formées).
 */
function costLowerBound(
  p: Plan,
  past: PastCounts,
  teams: RotationInput["teams"],
): number {
  const loads = categoryLoads(p);
  const N = teams.length;
  const W = p.workshops.length;
  const index = new Map(teams.map((t, i) => [t.id, i]));
  const members = (categoryId: string) =>
    p.teamsByCategory.get(categoryId)!.map((t) => index.get(t.id)!);
  let unvisited = 0;
  for (const l of loads.placements) {
    let total = 0;
    let perTeam = 0;
    for (const t of members(l.categoryId)) {
      let zeros = 0;
      const base = (l.segment * N + t) * W;
      for (let w = 0; w < W; w++) if (past.visits[base + w] === 0) zeros++;
      total += zeros;
      perTeam += Math.max(0, zeros - l.rounds);
    }
    unvisited += Math.max(0, total - l.placed, perTeam);
  }
  let repeats = 0;
  for (let k = 0; k < past.pairs.length; k++)
    repeats += Math.max(0, past.pairs[k] - 1);
  for (const m of loads.meetings) {
    const ids = members(m.categoryId);
    let met = 0;
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        if (past.pairs[Math.min(ids[i], ids[j]) * N + Math.max(ids[i], ids[j])])
          met++;
    repeats += Math.max(0, m.count - ((m.size * (m.size - 1)) / 2 - met));
  }
  return unvisited * LEX_WEIGHTS[0] + repeats * LEX_WEIGHTS[3];
}

/**
 * Un essai : construction (méthode du cercle par catégorie — appariements
 * sans répétition —, ateliers les moins visités), puis réaffectations
 * optimales bruitées des ateliers tour par tour (appariements inchangés),
 * puis recuit simulé sur les ateliers et les appariements ensemble.
 */
function solveOnce(
  input: RotationInput,
  p: Plan,
  past: PastCounts,
  rng: () => number,
  {
    deadline,
    lowerBound,
    withAnnealing,
    scale,
    annealIterations,
  }: {
    deadline: number;
    lowerBound: number;
    withAnnealing: boolean;
    scale: number;
    annealIterations: number;
  },
): Attempt {
  let truncated = false;
  const W = p.workshops.length;
  const R = input.rounds.length;
  const trioOk = p.workshops.map((w) => w.ruleType !== TRIO_RULE_EXCLUDED);
  const teams = input.teams;
  const N = teams.length;
  const teamIndex = new Map(teams.map((t, i) => [t.id, i]));
  const categoryIndex = new Map(p.categories.map((c, i) => [c, i]));
  const segmentCount = past.segmentCount;

  // Compteurs initialisés au passé figé (à zéro sans passé).
  const visits = past.visits.slice();
  const pairs = past.pairs.slice();
  const avoid = new Uint8Array(N * N);
  const rests = past.rests.slice();
  for (const [a, b] of input.avoidOpponents ?? []) {
    const i = teamIndex.get(a);
    const j = teamIndex.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    avoid[Math.min(i, j) * N + Math.max(i, j)] = 1;
  }
  let pastRepeats = 0;
  let pastAvoidHits = 0;
  for (let k = 0; k < past.pairs.length; k++) {
    pastRepeats += Math.max(0, past.pairs[k] - 1);
    if (avoid[k]) pastAvoidHits += past.pairs[k];
  }

  // ----- Construction -----
  const circles = p.categories.map((c) => {
    const list = shuffle(
      rng,
      p.teamsByCategory.get(c)!.map((t) => teamIndex.get(t.id)!),
    );
    if (list.length % 2 === 1) list.push(-1);
    // Ordre des tours du cercle tiré au hasard : selon les tours retenus,
    // les appariements se prêtent plus ou moins bien aux ateliers.
    const turns = shuffle(
      rng,
      Array.from({ length: Math.max(1, list.length - 1) }, (_, k) => k),
    );
    return { list, turns, played: 0 };
  });

  const slots: Slot[] = [];
  const slotsByRound: Slot[][] = [];
  // [tour][atelier] -> indexInRound * MAX_GROUPS + n° de rencontre, -1 = libre
  const occupant: Int32Array[] = [];

  function groupMembers(slot: Slot, group: number): number[] {
    const start = slot.groupStart[group];
    return Array.from(slot.teams.subarray(start, start + slot.sizes[group]));
  }

  for (let r = 0; r < R; r++) {
    const seg = p.segments[r];
    const roundSlots: Slot[] = [];
    const groups: { slot: Slot; group: number }[] = [];
    for (const alloc of p.allocations[r]) {
      if (p.teamsByCategory.get(alloc.categoryId)!.length < 2) continue;
      const c = categoryIndex.get(alloc.categoryId)!;
      const circle = circles[c];
      const size = circle.list.length;
      const turn = circle.turns[circle.played++ % (size - 1)];
      const others = circle.list.slice(1);
      const rotated = [
        circle.list[0],
        ...others.map((_, k) => others[(k + turn) % others.length]),
      ];
      let matchList: number[][] = [];
      let resting: number[] = [];
      for (let k = 0; k < size / 2; k++) {
        const a = rotated[k];
        const b = rotated[size - 1 - k];
        if (a === -1) resting.push(b);
        else if (b === -1) resting.push(a);
        else matchList.push([a, b]);
      }
      if (alloc.trio && resting.length === 1) {
        matchList[turn % matchList.length].push(resting[0]);
        resting = [];
      }
      if (matchList.length > alloc.matches) {
        // Ateliers insuffisants : les équipes les moins reposées se reposent.
        const order = matchList
          .map((m, k) => ({ m, k, load: m.reduce((s, t) => s + rests[t], 0) }))
          .sort((x, y) => x.load - y.load || x.k - y.k);
        const dropped = order.slice(0, matchList.length - alloc.matches);
        resting = resting.concat(...dropped.map((d) => d.m));
        matchList = order
          .slice(dropped.length)
          .sort((x, y) => x.k - y.k)
          .map((d) => d.m);
      }
      for (const t of resting) rests[t]++;
      const flat = [...matchList.flat(), ...resting];
      const groupOf = new Int32Array(flat.length).fill(-1);
      let pos = 0;
      matchList.forEach((m, g) => {
        for (let k = 0; k < m.length; k++) groupOf[pos++] = g;
      });
      const groupStart = new Int32Array(matchList.length);
      for (let g = 1; g < matchList.length; g++)
        groupStart[g] = groupStart[g - 1] + matchList[g - 1].length;
      const positionOf = new Int32Array(N).fill(-1);
      flat.forEach((t, k) => (positionOf[t] = k));
      const slot: Slot = {
        round: r,
        indexInRound: roundSlots.length,
        category: c,
        teams: Int32Array.from(flat),
        sizes: matchList.map((m) => m.length),
        groupOf,
        groupStart,
        workshopOf: new Int32Array(matchList.length).fill(-1),
        positionOf,
      };
      roundSlots.push(slot);
      slots.push(slot);
      matchList.forEach((_, g) => groups.push({ slot, group: g }));
    }
    // Ateliers : rencontres à trois d'abord, puis l'atelier le moins visité.
    const occ = new Int32Array(W).fill(-1);
    const ordered = [
      ...groups.filter((g) => g.slot.sizes[g.group] === 3),
      ...groups.filter((g) => g.slot.sizes[g.group] !== 3),
    ];
    for (const { slot, group } of ordered) {
      const members = groupMembers(slot, group);
      let chosen = -1;
      let chosenScore = Infinity;
      for (let w = 0; w < W; w++) {
        if (occ[w] !== -1) continue;
        if (slot.sizes[group] === 3 && !trioOk[w]) continue;
        let score = 0;
        for (const t of members) score += visits[(seg * N + t) * W + w];
        score = score * 4 + rng();
        if (score < chosenScore) {
          chosenScore = score;
          chosen = w;
        }
      }
      slot.workshopOf[group] = chosen;
      occ[chosen] = slot.indexInRound * MAX_GROUPS + group;
      for (const t of members) visits[(seg * N + t) * W + chosen]++;
    }
    slotsByRound.push(roundSlots);
    occupant.push(occ);
  }

  // ----- Coût -----
  let avoidHits = 0;
  let repeats = 0;
  let visitTotal = 0;
  let restTotal = 0;
  const pairKey = (a: number, b: number) => (a < b ? a * N + b : b * N + a);
  const addPair = (a: number, b: number) => {
    const k = pairKey(a, b);
    if (pairs[k] >= 1) repeats++;
    pairs[k]++;
    if (avoid[k]) avoidHits++;
  };
  const removePair = (a: number, b: number) => {
    const k = pairKey(a, b);
    pairs[k]--;
    if (pairs[k] >= 1) repeats--;
    if (avoid[k]) avoidHits--;
  };
  /** Ateliers non visités × VISIT_UNIT + écart de passages au-delà de 1. */
  const visitCost = (seg: number, t: number) => {
    const base = (seg * N + t) * W;
    let zeros = 0;
    let min = Infinity;
    let max = -Infinity;
    for (let w = 0; w < W; w++) {
      const v = visits[base + w];
      if (v === 0) zeros++;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return zeros * VISIT_UNIT + Math.max(0, max - min - 1);
  };
  /** visitCost de chaque équipe × période, tenu à jour avec visitTotal. */
  const visitCostOf = new Float64Array(segmentCount * N);
  const refreshVisitCost = (seg: number, t: number) => {
    const v = visitCost(seg, t);
    visitTotal += v - visitCostOf[seg * N + t];
    visitCostOf[seg * N + t] = v;
  };
  const categoryTeams = p.categories.map((c) =>
    p.teamsByCategory.get(c)!.map((t) => teamIndex.get(t.id)!),
  );
  const restCost = (c: number) => {
    let min = Infinity;
    let max = -Infinity;
    for (const t of categoryTeams[c]) {
      if (rests[t] < min) min = rests[t];
      if (rests[t] > max) max = rests[t];
    }
    return Math.max(0, max - min - 1);
  };
  const playingCategories = [...new Set(slots.map((s) => s.category))];
  const activeTeamSegments: [number, number][] = [];
  const seen = new Set<number>();
  for (const slot of slots)
    for (const t of slot.teams) {
      const key = p.segments[slot.round] * N + t;
      if (seen.has(key)) continue;
      seen.add(key);
      activeTeamSegments.push([p.segments[slot.round], t]);
    }

  /** Recalcule tous les compteurs à partir des slots. */
  function rebuild() {
    visits.set(past.visits);
    pairs.set(past.pairs);
    rests.set(past.rests);
    avoidHits = pastAvoidHits;
    repeats = pastRepeats;
    for (const occ of occupant) occ.fill(-1);
    for (const slot of slots) {
      const seg = p.segments[slot.round];
      slot.sizes.forEach((_, g) => {
        const m = groupMembers(slot, g);
        const w = slot.workshopOf[g];
        occupant[slot.round][w] = slot.indexInRound * MAX_GROUPS + g;
        for (let i = 0; i < m.length; i++) {
          visits[(seg * N + m[i]) * W + w]++;
          for (let j = i + 1; j < m.length; j++) addPair(m[i], m[j]);
        }
      });
      for (let k = 0; k < slot.teams.length; k++)
        if (slot.groupOf[k] === -1) rests[slot.teams[k]]++;
    }
    visitTotal = 0;
    visitCostOf.fill(0);
    for (const [seg, t] of activeTeamSegments) refreshVisitCost(seg, t);
    restTotal = 0;
    for (const c of playingCategories) restTotal += restCost(c);
  }
  rebuild();

  const weighted = (w: readonly number[]) => {
    const unvisited = Math.floor(visitTotal / VISIT_UNIT);
    const spread = visitTotal - unvisited * VISIT_UNIT;
    return (
      unvisited * w[0] +
      spread * w[1] +
      avoidHits * w[2] +
      repeats * w[3] +
      restTotal * w[4]
    );
  };

  // ----- Mouvements (réversibles : les rejouer annule leur effet) -----
  /** Deux équipes d'une même catégorie échangent leur place dans un tour. */
  function swapTeams(slot: Slot, i: number, j: number) {
    const seg = p.segments[slot.round];
    const a = slot.teams[i];
    const b = slot.teams[j];
    const gi = slot.groupOf[i];
    const gj = slot.groupOf[j];
    const restMoves = gi === -1 || gj === -1;
    const restBefore = restMoves ? restCost(slot.category) : 0;
    if (gi !== -1) moveOut(slot, seg, gi, a, b);
    if (gj !== -1) moveOut(slot, seg, gj, b, a);
    if (gi === -1) {
      rests[a]--;
      rests[b]++;
    }
    if (gj === -1) {
      rests[b]--;
      rests[a]++;
    }
    slot.teams[i] = b;
    slot.teams[j] = a;
    slot.positionOf[a] = j;
    slot.positionOf[b] = i;
    refreshVisitCost(seg, a);
    refreshVisitCost(seg, b);
    if (restMoves) restTotal += restCost(slot.category) - restBefore;
  }

  /** Dans la rencontre g, l'équipe out cède sa place à inn. */
  function moveOut(
    slot: Slot,
    seg: number,
    g: number,
    out: number,
    inn: number,
  ) {
    const start = slot.groupStart[g];
    const end = start + slot.sizes[g];
    for (let k = start; k < end; k++) {
      const t = slot.teams[k];
      if (t === out) continue;
      removePair(out, t);
      addPair(inn, t);
    }
    const w = slot.workshopOf[g];
    visits[(seg * N + out) * W + w]--;
    visits[(seg * N + inn) * W + w]++;
  }

  /** Deux ateliers échangent leurs rencontres (l'un peut être libre). */
  function swapWorkshops(r: number, w1: number, w2: number) {
    const seg = p.segments[r];
    const occ = occupant[r];
    const o1 = occ[w1];
    const o2 = occ[w2];
    if (o1 !== -1) moveMatch(r, seg, o1, w1, w2);
    if (o2 !== -1) moveMatch(r, seg, o2, w2, w1);
    occ[w1] = o2;
    occ[w2] = o1;
  }

  /** Déplace la rencontre o (codée) de l'atelier from vers to. */
  function moveMatch(
    r: number,
    seg: number,
    o: number,
    from: number,
    to: number,
  ) {
    const slot = slotsByRound[r][Math.floor(o / MAX_GROUPS)];
    const g = o % MAX_GROUPS;
    const start = slot.groupStart[g];
    const end = start + slot.sizes[g];
    for (let k = start; k < end; k++) {
      const t = slot.teams[k];
      const base = (seg * N + t) * W;
      visits[base + from]--;
      visits[base + to]++;
      refreshVisitCost(seg, t);
    }
    slot.workshopOf[g] = to;
  }

  const trioAllowedAt = (r: number, from: number, to: number) => {
    const o = occupant[r][from];
    if (o === -1) return true;
    const slot = slotsByRound[r][Math.floor(o / MAX_GROUPS)];
    return slot.sizes[o % MAX_GROUPS] !== 3 || trioOk[to];
  };

  const swappable = slots.filter(
    (s) => s.sizes.length + (s.groupOf.includes(-1) ? 1 : 0) >= 2,
  );
  // Slots d'une même catégorie et d'une même période de visites.
  const byGroup = new Map<string, Slot[]>();
  for (const s of slots) {
    const key = `${s.category}|${p.segments[s.round]}`;
    byGroup.set(key, [...(byGroup.get(key) ?? []), s]);
  }
  const siblings = new Map<Slot, Slot[]>(
    slots.map((s) => [s, byGroup.get(`${s.category}|${p.segments[s.round]}`)!]),
  );
  const placeOf = (s: Slot, k: number) =>
    s.groupOf[k] === -1 ? -1 : s.workshopOf[s.groupOf[k]];

  /**
   * Partenaire d'un échange composé : un autre tour de la même période où
   * a et b occupent les places inverses. Échanger a et b dans les deux
   * tours laisse passages et repos inchangés ; seuls les adversaires
   * changent.
   */
  function compensatingSwap(slot: Slot, i: number, j: number): boolean {
    const a = slot.teams[i];
    const b = slot.teams[j];
    const pa = placeOf(slot, i);
    const pb = placeOf(slot, j);
    const others = siblings.get(slot)!;
    let count = 0;
    for (const other of others)
      if (other !== slot && inverted(other, a, b, pa, pb)) count++;
    if (!count) return false;
    let pick = randomInt(rng, count);
    for (const other of others) {
      if (other === slot || !inverted(other, a, b, pa, pb)) continue;
      if (pick-- === 0) {
        partner = other;
        partnerI = other.positionOf[a];
        partnerJ = other.positionOf[b];
        return true;
      }
    }
    return false;
  }
  const inverted = (s: Slot, a: number, b: number, pa: number, pb: number) =>
    placeOf(s, s.positionOf[a]) === pb && placeOf(s, s.positionOf[b]) === pa;
  let partner: Slot = slots[0];
  let partnerI = 0;
  let partnerJ = 0;

  type State = { teams: Int32Array; workshopOf: Int32Array }[];
  const snapshot = (): State =>
    slots.map((s) => ({
      teams: s.teams.slice(),
      workshopOf: s.workshopOf.slice(),
    }));
  const restore = (state: State) => {
    slots.forEach((s, k) => {
      s.teams.set(state[k].teams);
      s.teams.forEach((t, pos) => (s.positionOf[t] = pos));
      s.workshopOf.set(state[k].workshopOf);
    });
    rebuild();
  };

  let best = weighted(LEX_WEIGHTS);
  let bestState = snapshot();

  /**
   * Recuit simulé depuis l'état courant ; finit sur le meilleur état
   * rencontré. teamMoveShare = part des échanges d'équipes (le reste :
   * échanges d'ateliers dans un tour).
   */
  function anneal(
    teamMoveShare: number,
    idleLimit: number,
    maxIterations: number,
  ) {
    const canSwapTeams = swappable.length > 0 && teamMoveShare > 0;
    const canSwapWorkshops = W >= 2 && R > 0 && teamMoveShare < 1;
    if (!canSwapTeams && !canSwapWorkshops) return;
    let cost = weighted(SEARCH_WEIGHTS);
    let temperature = TEMPERATURE_START;
    const cooling = Math.pow(
      TEMPERATURE_END / TEMPERATURE_START,
      1 / COOLING_CYCLE,
    );
    for (
      let it = 0, idle = 0;
      best > lowerBound && idle < idleLimit && it < maxIterations;
      it++, idle++
    ) {
      if ((it & 1023) === 0 && Date.now() > deadline) {
        truncated = true;
        break;
      }
      temperature *= cooling;
      if (temperature < TEMPERATURE_END) temperature = TEMPERATURE_START;
      // Mouvement tenté, rejoué à l'identique pour l'annuler.
      let slot: Slot | null = null;
      let compound = false;
      let x = 0;
      let y = 0;
      let r = 0;
      if (canSwapTeams && (!canSwapWorkshops || rng() < teamMoveShare)) {
        slot = swappable[randomInt(rng, swappable.length)];
        x = randomInt(rng, slot.teams.length);
        y = randomInt(rng, slot.teams.length);
        if (slot.groupOf[x] === slot.groupOf[y]) continue;
        compound = rng() < COMPENSATED_SHARE && compensatingSwap(slot, x, y);
        swapTeams(slot, x, y);
        if (compound) swapTeams(partner, partnerI, partnerJ);
      } else {
        r = randomInt(rng, R);
        x = randomInt(rng, W);
        y = randomInt(rng, W);
        if (x === y || (occupant[r][x] === -1 && occupant[r][y] === -1))
          continue;
        if (!trioAllowedAt(r, x, y) || !trioAllowedAt(r, y, x)) continue;
        swapWorkshops(r, x, y);
      }
      const candidate = weighted(SEARCH_WEIGHTS);
      if (
        candidate <= cost ||
        rng() < Math.exp((cost - candidate) / temperature)
      ) {
        cost = candidate;
        const lex = weighted(LEX_WEIGHTS);
        if (lex < best) {
          best = lex;
          bestState = snapshot();
          idle = 0;
        }
      } else if (slot) {
        if (compound) swapTeams(partner, partnerI, partnerJ);
        swapTeams(slot, x, y);
      } else swapWorkshops(r, x, y);
    }
    restore(bestState);
  }

  /**
   * Réaffecte au mieux les rencontres d'un tour aux ateliers (affectation
   * optimale, bruitée) en minimisant Σ passages² des équipes concernées.
   */
  function reassignRound(r: number, noise: number) {
    const seg = p.segments[r];
    const occ = occupant[r];
    const matches: number[] = []; // rencontres codées du tour
    for (let w = 0; w < W; w++) if (occ[w] !== -1) matches.push(occ[w]);
    if (!matches.length) return;
    const slotOf = (o: number) => slotsByRound[r][Math.floor(o / MAX_GROUPS)];
    for (const o of matches) {
      const slot = slotOf(o);
      const g = o % MAX_GROUPS;
      const start = slot.groupStart[g];
      for (let k = start; k < start + slot.sizes[g]; k++)
        visits[(seg * N + slot.teams[k]) * W + slot.workshopOf[g]]--;
    }
    const cost = matches.map((o) => {
      const slot = slotOf(o);
      const g = o % MAX_GROUPS;
      const start = slot.groupStart[g];
      const row = new Array<number>(W);
      for (let w = 0; w < W; w++) {
        if (slot.sizes[g] === 3 && !trioOk[w]) {
          row[w] = 1e9;
          continue;
        }
        let c = 0;
        for (let k = start; k < start + slot.sizes[g]; k++)
          c += 2 * visits[(seg * N + slot.teams[k]) * W + w] + 1;
        row[w] = c + noise * rng();
      }
      return row;
    });
    const assignment = hungarian(cost);
    occ.fill(-1);
    matches.forEach((o, m) => {
      const slot = slotOf(o);
      const g = o % MAX_GROUPS;
      const w = assignment[m];
      slot.workshopOf[g] = w;
      occ[w] = o;
      const start = slot.groupStart[g];
      for (let k = start; k < start + slot.sizes[g]; k++) {
        visits[(seg * N + slot.teams[k]) * W + w]++;
        refreshVisitCost(seg, slot.teams[k]);
      }
    });
  }

  function reassignPhase(idleLimit: number, maxIterations: number) {
    for (
      let it = 0, idle = 0;
      best > lowerBound && idle < idleLimit && it < maxIterations && R > 0;
      it++, idle++
    ) {
      if ((it & 63) === 0 && Date.now() > deadline) {
        truncated = true;
        break;
      }
      reassignRound(randomInt(rng, R), REASSIGN_NOISE);
      const lex = weighted(LEX_WEIGHTS);
      if (lex < best) {
        best = lex;
        bestState = snapshot();
        idle = 0;
      }
    }
    restore(bestState);
  }

  const budget = (n: number) => Math.round(n * scale);
  if (withAnnealing) {
    reassignPhase(
      budget(REASSIGN_IDLE_BEFORE_ANNEAL),
      budget(REASSIGN_MAX_BEFORE_ANNEAL),
    );
    if (!truncated) anneal(0.5, annealIterations, annealIterations);
  } else reassignPhase(budget(REASSIGN_IDLE_QUICK), budget(REASSIGN_MAX_QUICK));

  // ----- Résultat -----
  const matches: PlannedMatch[] = [];
  for (const slot of slots)
    slot.sizes.forEach((_, g) => {
      matches.push({
        phase: "rotation",
        round: input.rounds[slot.round].round,
        workshopId: p.workshops[slot.workshopOf[g]].id,
        categoryId: p.categories[slot.category],
        teams: groupMembers(slot, g).map((t, pos) => ({
          teamId: teams[t].id,
          position: pos + 1,
        })),
      });
    });
  return { cost: best, matches, truncated };
}

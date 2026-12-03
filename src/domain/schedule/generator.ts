import { createRng, randomInt, shuffle } from "./random";
import {
  categoriesOf,
  roundCategories,
  rotationWorkshops,
  TRIO_RULE_EXCLUDED,
  visitSegments,
  type RotationRound,
} from "./quality";
import type { PlannedMatch, TeamRef, WorkshopRef } from "./types";

export type RotationInput = {
  rounds: RotationRound[];
  teams: TeamRef[];
  workshops: WorkshopRef[];
  oddTeamMode: "bye" | "trio";
  /** Paires d'équipes à ne pas faire se rencontrer (si possible). */
  avoidOpponents?: [string, string][];
  seed: number;
  timeBudgetMs?: number;
};

const DEFAULT_TIME_BUDGET_MS = 3000;

/*
 * Critères, du plus grave au moins grave : [adversaires à éviter qui se
 * rencontrent, ateliers non visités, écart de passages > 1, adversaires
 * répétés, écart de repos > 1 dans une catégorie]. Les contraintes dures
 * (une rencontre par équipe / par atelier et par tour, pas de rencontre
 * mixte, rencontre à trois hors atelier « versus ») sont garanties par la
 * construction et par les mouvements : elles n'entrent pas dans le coût.
 *
 * La meilleure solution est retenue selon l'ordre lexicographique
 * (LEX_WEIGHTS). Le recuit simulé suit des poids modérés (SEARCH_WEIGHTS)
 * qui lui permettent de dégrader un critère pour en débloquer un autre.
 */
const LEX_WEIGHTS = [1e12, 1e9, 1e6, 1e3, 1] as const;
const SEARCH_WEIGHTS = [100, 4, 4, 1, 1] as const;
const VISIT_UNIT = 2 ** 24; // codage : ateliers non visités × unité + écart

const TEMPERATURE_START = 2;
const TEMPERATURE_END = 0.05;
const COOLING_CYCLE = 150_000; // itérations par cycle de refroidissement
const COMPENSATED_SHARE = 0.7; // part des échanges d'équipes composés
/** Bruit de la réaffectation optimale des ateliers d'un tour. */
const REASSIGN_NOISE = 2.5;
/** Réaffectations (ou itérations du recuit) sans progrès avant d'arrêter. */
const REASSIGN_IDLE_QUICK = 40_000;
const REASSIGN_IDLE_BEFORE_ANNEAL = 5_000;
const ANNEAL_IDLE = 800_000;
/**
 * Essais au plus ; chacun repart d'une construction tirée au hasard. Les
 * premiers se limitent aux réaffectations d'ateliers (rapides, et souvent
 * suffisantes quand tours = ateliers) ; les suivants ajoutent le recuit.
 */
const MAX_ATTEMPTS = 10;
const QUICK_ATTEMPTS = 2;
/** Part du budget de temps réservée aux essais rapides. */
const QUICK_BUDGET_SHARE = 0.25;

type Allocation = { categoryId: string; matches: number; trio: boolean };

/**
 * Nombre de rencontres par catégorie sur un tour : ⌊n/2⌋ chacune, réduit
 * au prorata si les ateliers manquent ; une rencontre à trois (mode trio,
 * effectif impair) seulement s'il reste un atelier non « versus ».
 */
function allocateRound(
  categories: { id: string; size: number }[],
  workshopCount: number,
  trioWorkshopCount: number,
  oddTeamMode: "bye" | "trio",
): Allocation[] {
  const wanted = categories.map((c) =>
    c.size >= 2 ? Math.floor(c.size / 2) : 0,
  );
  const total = wanted.reduce((a, b) => a + b, 0);
  let counts = wanted;
  if (total > workshopCount) {
    const quotas = wanted.map((d) => (workshopCount * d) / total);
    counts = quotas.map(Math.floor);
    let left = workshopCount - counts.reduce((a, b) => a + b, 0);
    const order = quotas
      .map((q, i) => ({ i, frac: q - Math.floor(q) }))
      .sort((a, b) => b.frac - a.frac || a.i - b.i);
    for (const { i } of order) {
      if (left === 0) break;
      counts[i]++;
      left--;
    }
  }
  let triosLeft = trioWorkshopCount;
  return categories.map((c, i) => {
    const trio =
      oddTeamMode === "trio" &&
      c.size % 2 === 1 &&
      c.size >= 3 &&
      counts[i] === wanted[i] &&
      triosLeft > 0;
    if (trio) triosLeft--;
    return { categoryId: c.id, matches: counts[i], trio };
  });
}

type Plan = {
  categories: string[];
  teamsByCategory: Map<string, TeamRef[]>;
  workshops: WorkshopRef[];
  segments: number[];
  allocations: Allocation[][];
};

function plan(
  input: Pick<RotationInput, "rounds" | "teams" | "workshops" | "oddTeamMode">,
): Plan {
  const workshops = rotationWorkshops(input.workshops);
  const trioCount = workshops.filter(
    (w) => w.ruleType !== TRIO_RULE_EXCLUDED,
  ).length;
  const categories = categoriesOf(input.teams);
  const teamsByCategory = new Map<string, TeamRef[]>(
    categories.map((c) => [c, input.teams.filter((t) => t.categoryId === c)]),
  );
  const allocations = input.rounds.map((r) =>
    allocateRound(
      roundCategories(r, categories).map((id) => ({
        id,
        size: teamsByCategory.get(id)!.length,
      })),
      workshops.length,
      trioCount,
      input.oddTeamMode,
    ),
  );
  return {
    categories,
    teamsByCategory,
    workshops,
    segments: visitSegments(input.rounds),
    allocations,
  };
}

/**
 * Par période de visites et par catégorie (d'au moins deux équipes) :
 * places en rencontre sur l'ensemble des tours ; par catégorie : nombre de
 * paires d'adversaires formées (une rencontre à trois en forme trois).
 */
function categoryLoads(p: Plan) {
  const placements = new Map<string, { size: number; placed: number }>();
  const meetings = new Map<string, { size: number; count: number }>();
  const restingPerRound = p.allocations.map((alloc, r) => {
    let resting = 0;
    for (const a of alloc) {
      const size = p.teamsByCategory.get(a.categoryId)!.length;
      if (size < 2) continue;
      const placed = 2 * a.matches + (a.trio ? 1 : 0);
      resting += size - placed;
      const key = `${p.segments[r]}|${a.categoryId}`;
      const pl = placements.get(key) ?? { size, placed: 0 };
      pl.placed += placed;
      placements.set(key, pl);
      const m = meetings.get(a.categoryId) ?? { size, count: 0 };
      m.count += a.matches + (a.trio ? 2 : 0);
      meetings.set(a.categoryId, m);
    }
    return resting;
  });
  return {
    placements: [...placements.values()],
    meetings: [...meetings.values()],
    restingPerRound,
  };
}

/**
 * À afficher avant génération : équipes au repos par tour (au plus) et
 * impossibilité de faire visiter tous les ateliers à toutes les équipes.
 */
export function capacityNotice(
  input: Pick<RotationInput, "rounds" | "teams" | "workshops" | "oddTeamMode">,
): { restingPerRound: number; workshopsUnreachable: boolean } {
  const p = plan(input);
  const loads = categoryLoads(p);
  return {
    restingPerRound: Math.max(0, ...loads.restingPerRound),
    workshopsUnreachable: loads.placements.some(
      (l) => l.placed < p.workshops.length * l.size,
    ),
  };
}

/** Une catégorie sur un tour : équipes rangées par rencontre, puis au repos. */
type Slot = {
  round: number; // index dans input.rounds
  indexInRound: number;
  category: number;
  teams: Int32Array; // index d'équipes
  sizes: number[]; // taille de chaque rencontre
  groupOf: Int32Array; // position -> n° de rencontre, -1 = repos
  workshopOf: Int32Array; // n° de rencontre -> atelier
};

/** Identifie une rencontre dans un tour : indexInRound * MAX_GROUPS + n°. */
const MAX_GROUPS = 1 << 12;

type Attempt = { cost: number; matches: PlannedMatch[] };

export function generateRotation(input: RotationInput): PlannedMatch[] {
  const p = plan(input);
  if (p.workshops.length === 0) throw new Error("NO_ROTATION_WORKSHOP");
  const rng = createRng(input.seed);
  const budget = input.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS;
  const started = Date.now();
  const deadline = started + budget;
  const quickDeadline = started + budget * QUICK_BUDGET_SHARE;
  const lowerBound = costLowerBound(p);
  let best: Attempt | null = null;
  for (let k = 0; k < MAX_ATTEMPTS; k++) {
    const quick = k < QUICK_ATTEMPTS && Date.now() < quickDeadline;
    const result = solveOnce(input, p, rng, {
      deadline: quick ? quickDeadline : deadline,
      lowerBound,
      withAnnealing: !quick,
    });
    if (!best || result.cost < best.cost) best = result;
    if (best.cost <= lowerBound || Date.now() > deadline) break;
  }
  const workshopOrder = new Map(p.workshops.map((w, i) => [w.id, i]));
  return best!.matches.sort(
    (a, b) =>
      a.round! - b.round! ||
      workshopOrder.get(a.workshopId)! - workshopOrder.get(b.workshopId)!,
  );
}

/**
 * Minorant du coût (LEX_WEIGHTS) : ateliers forcément non visités faute de
 * passages, adversaires forcément répétés faute d'adversaires différents.
 * La recherche s'arrête dès qu'elle l'atteint.
 */
function costLowerBound(p: Plan): number {
  const loads = categoryLoads(p);
  let unvisited = 0;
  for (const l of loads.placements)
    unvisited += Math.max(0, p.workshops.length * l.size - l.placed);
  let repeats = 0;
  for (const m of loads.meetings)
    repeats += Math.max(0, m.count - (m.size * (m.size - 1)) / 2);
  return unvisited * LEX_WEIGHTS[1] + repeats * LEX_WEIGHTS[3];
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
  rng: () => number,
  {
    deadline,
    lowerBound,
    withAnnealing,
  }: { deadline: number; lowerBound: number; withAnnealing: boolean },
): Attempt {
  const W = p.workshops.length;
  const R = input.rounds.length;
  const trioOk = p.workshops.map((w) => w.ruleType !== TRIO_RULE_EXCLUDED);
  const teams = input.teams;
  const N = teams.length;
  const teamIndex = new Map(teams.map((t, i) => [t.id, i]));
  const categoryIndex = new Map(p.categories.map((c, i) => [c, i]));
  const segmentCount = R ? p.segments[R - 1] + 1 : 0;

  const visits = new Int32Array(segmentCount * N * W);
  const pairs = new Int32Array(N * N);
  const avoid = new Uint8Array(N * N);
  const rests = new Int32Array(N);
  for (const [a, b] of input.avoidOpponents ?? []) {
    const i = teamIndex.get(a);
    const j = teamIndex.get(b);
    if (i === undefined || j === undefined || i === j) continue;
    avoid[Math.min(i, j) * N + Math.max(i, j)] = 1;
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
    const out: number[] = [];
    for (let k = 0; k < slot.teams.length; k++)
      if (slot.groupOf[k] === group) out.push(slot.teams[k]);
    return out;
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
      const slot: Slot = {
        round: r,
        indexInRound: roundSlots.length,
        category: c,
        teams: Int32Array.from(flat),
        sizes: matchList.map((m) => m.length),
        groupOf,
        workshopOf: new Int32Array(matchList.length).fill(-1),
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
    visits.fill(0);
    pairs.fill(0);
    rests.fill(0);
    avoidHits = 0;
    repeats = 0;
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
    for (const [seg, t] of activeTeamSegments) visitTotal += visitCost(seg, t);
    restTotal = 0;
    for (const c of playingCategories) restTotal += restCost(c);
  }
  rebuild();

  const weighted = (w: readonly number[]) => {
    const unvisited = Math.floor(visitTotal / VISIT_UNIT);
    const spread = visitTotal - unvisited * VISIT_UNIT;
    return (
      avoidHits * w[0] +
      unvisited * w[1] +
      spread * w[2] +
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
    const before = visitCost(seg, a) + visitCost(seg, b);
    const restBefore = restMoves ? restCost(slot.category) : 0;
    for (const [g, out, inn] of [
      [gi, a, b],
      [gj, b, a],
    ] as const) {
      if (g === -1) continue;
      for (let k = 0; k < slot.teams.length; k++) {
        if (slot.groupOf[k] !== g || slot.teams[k] === out) continue;
        removePair(out, slot.teams[k]);
        addPair(inn, slot.teams[k]);
      }
      const w = slot.workshopOf[g];
      visits[(seg * N + out) * W + w]--;
      visits[(seg * N + inn) * W + w]++;
    }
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
    visitTotal += visitCost(seg, a) + visitCost(seg, b) - before;
    if (restMoves) restTotal += restCost(slot.category) - restBefore;
  }

  /** Deux ateliers échangent leurs rencontres (l'un peut être libre). */
  function swapWorkshops(r: number, w1: number, w2: number) {
    const seg = p.segments[r];
    const occ = occupant[r];
    const o1 = occ[w1];
    const o2 = occ[w2];
    const moves: { slot: Slot; group: number; to: number }[] = [];
    if (o1 !== -1)
      moves.push({
        slot: slotsByRound[r][Math.floor(o1 / MAX_GROUPS)],
        group: o1 % MAX_GROUPS,
        to: w2,
      });
    if (o2 !== -1)
      moves.push({
        slot: slotsByRound[r][Math.floor(o2 / MAX_GROUPS)],
        group: o2 % MAX_GROUPS,
        to: w1,
      });
    const members = moves.map((m) => groupMembers(m.slot, m.group));
    let before = 0;
    for (const ms of members) for (const t of ms) before += visitCost(seg, t);
    moves.forEach((m, k) => {
      const from = m.slot.workshopOf[m.group];
      for (const t of members[k]) {
        visits[(seg * N + t) * W + from]--;
        visits[(seg * N + t) * W + m.to]++;
      }
      m.slot.workshopOf[m.group] = m.to;
    });
    occ[w1] = o2;
    occ[w2] = o1;
    let after = 0;
    for (const ms of members) for (const t of ms) after += visitCost(seg, t);
    visitTotal += after - before;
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
  const siblings = new Map<string, Slot[]>();
  for (const s of slots) {
    const key = `${s.category}|${p.segments[s.round]}`;
    siblings.set(key, [...(siblings.get(key) ?? []), s]);
  }
  const placeOf = (s: Slot, k: number) =>
    s.groupOf[k] === -1 ? -1 : s.workshopOf[s.groupOf[k]];

  /**
   * Partenaire d'un échange composé : un autre tour de la même période où
   * a et b occupent les places inverses. Échanger a et b dans les deux
   * tours laisse passages et repos inchangés ; seuls les adversaires
   * changent.
   */
  function compensatingSwap(slot: Slot, i: number, j: number) {
    const a = slot.teams[i];
    const b = slot.teams[j];
    const pa = placeOf(slot, i);
    const pb = placeOf(slot, j);
    const candidates: [Slot, number, number][] = [];
    for (const other of siblings.get(
      `${slot.category}|${p.segments[slot.round]}`,
    )!) {
      if (other === slot) continue;
      const ia = other.teams.indexOf(a);
      const ib = other.teams.indexOf(b);
      if (placeOf(other, ia) === pb && placeOf(other, ib) === pa)
        candidates.push([other, ia, ib]);
    }
    if (!candidates.length) return null;
    return candidates[randomInt(rng, candidates.length)];
  }

  type State = { teams: Int32Array; workshopOf: Int32Array }[];
  const snapshot = (): State =>
    slots.map((s) => ({
      teams: s.teams.slice(),
      workshopOf: s.workshopOf.slice(),
    }));
  const restore = (state: State) => {
    slots.forEach((s, k) => {
      s.teams.set(state[k].teams);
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
  function anneal(teamMoveShare: number, idleLimit: number) {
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
      best > lowerBound && idle < idleLimit;
      it++, idle++
    ) {
      if ((it & 1023) === 0 && Date.now() > deadline) break;
      temperature *= cooling;
      if (temperature < TEMPERATURE_END) temperature = TEMPERATURE_START;
      let undo: () => void;
      if (canSwapTeams && (!canSwapWorkshops || rng() < teamMoveShare)) {
        const slot = swappable[randomInt(rng, swappable.length)];
        const i = randomInt(rng, slot.teams.length);
        const j = randomInt(rng, slot.teams.length);
        if (slot.groupOf[i] === slot.groupOf[j]) continue;
        const partner =
          rng() < COMPENSATED_SHARE ? compensatingSwap(slot, i, j) : null;
        swapTeams(slot, i, j);
        if (partner) {
          const [other, i2, j2] = partner;
          swapTeams(other, i2, j2);
          undo = () => {
            swapTeams(other, i2, j2);
            swapTeams(slot, i, j);
          };
        } else undo = () => swapTeams(slot, i, j);
      } else {
        const r = randomInt(rng, R);
        const w1 = randomInt(rng, W);
        const w2 = randomInt(rng, W);
        if (w1 === w2 || (occupant[r][w1] === -1 && occupant[r][w2] === -1))
          continue;
        if (!trioAllowedAt(r, w1, w2) || !trioAllowedAt(r, w2, w1)) continue;
        swapWorkshops(r, w1, w2);
        undo = () => swapWorkshops(r, w1, w2);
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
      } else undo();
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
    const groups: { slot: Slot; group: number; members: number[] }[] = [];
    for (let w = 0; w < W; w++) {
      const o = occ[w];
      if (o === -1) continue;
      const slot = slotsByRound[r][Math.floor(o / MAX_GROUPS)];
      const group = o % MAX_GROUPS;
      groups.push({ slot, group, members: groupMembers(slot, group) });
    }
    if (!groups.length) return;
    let before = 0;
    for (const g of groups) {
      for (const t of g.members) before += visitCost(seg, t);
      for (const t of g.members)
        visits[(seg * N + t) * W + g.slot.workshopOf[g.group]]--;
    }
    const cost = groups.map((g) =>
      p.workshops.map((_, w) => {
        if (g.slot.sizes[g.group] === 3 && !trioOk[w]) return 1e9;
        let c = 0;
        for (const t of g.members) c += 2 * visits[(seg * N + t) * W + w] + 1;
        return c + noise * rng();
      }),
    );
    const assignment = hungarian(cost);
    occ.fill(-1);
    groups.forEach((g, k) => {
      const w = assignment[k];
      g.slot.workshopOf[g.group] = w;
      occ[w] = g.slot.indexInRound * MAX_GROUPS + g.group;
      for (const t of g.members) visits[(seg * N + t) * W + w]++;
    });
    let after = 0;
    for (const g of groups)
      for (const t of g.members) after += visitCost(seg, t);
    visitTotal += after - before;
  }

  function reassignPhase(idleLimit: number) {
    for (
      let it = 0, idle = 0;
      best > lowerBound && idle < idleLimit && R > 0;
      it++, idle++
    ) {
      if ((it & 63) === 0 && Date.now() > deadline) break;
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

  if (withAnnealing) {
    reassignPhase(REASSIGN_IDLE_BEFORE_ANNEAL);
    anneal(0.5, ANNEAL_IDLE);
  } else reassignPhase(REASSIGN_IDLE_QUICK);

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
  return { cost: best, matches };
}

/**
 * Affectation de coût minimal (méthode hongroise) : lignes ≤ colonnes ;
 * renvoie la colonne choisie pour chaque ligne.
 */
function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  const m = cost[0].length;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(m + 1).fill(0);
  const rowOf = new Array<number>(m + 1).fill(0); // colonne -> ligne (1-based)
  const way = new Array<number>(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    rowOf[0] = i;
    let j0 = 0;
    const minv = new Array<number>(m + 1).fill(Infinity);
    const used = new Array<boolean>(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = rowOf[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (used[j]) {
          u[rowOf[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (rowOf[j0] !== 0);
    do {
      const j1 = way[j0];
      rowOf[j0] = rowOf[j1];
      j0 = j1;
    } while (j0 !== 0);
  }
  const result = new Array<number>(n).fill(-1);
  for (let j = 1; j <= m; j++) if (rowOf[j] > 0) result[rowOf[j] - 1] = j - 1;
  return result;
}

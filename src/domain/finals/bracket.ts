import type { FinalsFormat } from "@/domain/tournament/finals";

/** Provenance d'une équipe : tête de série directe, ou issue d'une rencontre (index dans `matches`). */
export type Source = { kind: "seed"; seed: number } | { kind: "winner" | "loser"; match: number };

export type Stage = "main" | "third" | "placement" | "pool";

export type PlannedFinal = {
  index: number;
  round: number;
  stage: Stage;
  label: string;
  a: Source;
  b: Source;
  template: "main" | "final";
  /** Places attribuées au vainqueur / perdant ; null si la rencontre ne fixe pas de place. */
  places: [number, number] | null;
};

export type Bye = { seed: number; toMatch: number; side: "a" | "b" };

export type BracketPlan = { matches: PlannedFinal[]; byes: Bye[] };

export type BracketOptions = { thirdPlace: boolean; placementMatches: boolean };

const ROUND_NAMES: Record<number, string> = {
  1: "Finale",
  2: "Demi-finale",
  4: "Quart de finale",
  8: "Huitième de finale",
  16: "Seizième de finale",
  32: "Trente-deuxième de finale",
};

const ordinal = (n: number) => (n === 1 ? "1re" : `${n}e`);

/** Ordre des têtes de série dans un tableau de taille `size` (1–N, 4–5, 2–7, 3–6 pour 8). */
function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const next = order.length * 2;
    order = order.flatMap((s) => [s, next + 1 - s]);
  }
  return order.slice(0, size);
}

type Node = { kind: "seed"; seed: number } | { kind: "match"; match: number } | null;

function sourceOf(n: NonNullable<Node>): Source {
  return n.kind === "seed" ? { kind: "seed", seed: n.seed } : { kind: "winner", match: n.match };
}

const MAX_BRACKET: Partial<Record<FinalsFormat, number>> = {
  final: 2,
  semis: 4,
  quarters: 8,
};

function buildElimination(
  format: Exclude<FinalsFormat, "none" | "custom">,
  qualifiers: number,
  opts: BracketOptions,
): BracketPlan {
  const matches: PlannedFinal[] = [];
  const byes: Bye[] = [];
  const q = Math.min(qualifiers, MAX_BRACKET[format] ?? qualifiers);
  if (q < 2) return { matches, byes };
  let size = 2;
  while (size < q) size *= 2;
  const levels = Math.log2(size);

  let nodes: Node[] = seedOrder(size).map((s) => (s <= q ? { kind: "seed", seed: s } : null));
  const levelNodes: Node[][] = [nodes];
  const levelMatchCount = new Map<number, number>();
  const finalLevel = levels;

  const push = (m: Omit<PlannedFinal, "index">): number => {
    matches.push({ ...m, index: matches.length });
    return matches.length - 1;
  };

  for (let level = 1; level <= levels; level++) {
    const remaining = levels - level;
    const next: Node[] = [];
    for (let i = 0; i < nodes.length; i += 2) {
      const [a, b] = [nodes[i], nodes[i + 1]];
      if (a && b) {
        const k = (levelMatchCount.get(level) ?? 0) + 1;
        levelMatchCount.set(level, k);
        const name = ROUND_NAMES[2 ** remaining];
        const isFinal = level === finalLevel;
        const index = push({
          round: level,
          stage: "main",
          label: isFinal ? name : `${name} ${k}`,
          a: sourceOf(a),
          b: sourceOf(b),
          template: isFinal ? "final" : "main",
          places: isFinal ? [1, 2] : null,
        });
        if (level > 1) {
          if (a.kind === "seed") byes.push({ seed: a.seed, toMatch: index, side: "a" });
          if (b.kind === "seed") byes.push({ seed: b.seed, toMatch: index, side: "b" });
        }
        next.push({ kind: "match", match: index });
      } else {
        next.push(a ?? b);
      }
    }
    nodes = next;
    levelNodes.push(nodes);
  }

  // Petite finale : seulement si les deux demi-finales existent (sinon un seul perdant, place 3).
  const semiNodes = levels >= 2 ? levelNodes[levels - 1] : [];
  const semiLosers = semiNodes.length === 2 && semiNodes.every((n) => n?.kind === "match");
  if (opts.thirdPlace && format !== "final" && semiLosers) {
    push({
      round: finalLevel,
      stage: "third",
      label: "Petite finale",
      a: { kind: "loser", match: (semiNodes[0] as { match: number }).match },
      b: { kind: "loser", match: (semiNodes[1] as { match: number }).match },
      template: "final",
      places: [3, 4],
    });
  }

  if (opts.placementMatches && format === "quarters" && size === 8) {
    // Perdants des quarts (tour 1) : mini-tableau 5–8 construit comme le tableau principal.
    const quarterNodes = levelNodes[1];
    type LNode = { kind: "loser" | "winner"; match: number } | null;
    const nodes5: LNode[] = quarterNodes.map((n) => (n?.kind === "match" ? { kind: "loser", match: n.match } : null));
    const semis: LNode[] = [];
    for (let i = 0; i < 4; i += 2) {
      const [a, b] = [nodes5[i], nodes5[i + 1]];
      if (a && b) {
        const idx = push({
          round: 2,
          stage: "placement",
          label: `Match de classement 5–8 n°${i / 2 + 1}`,
          a,
          b,
          template: "main",
          places: null,
        });
        semis.push({ kind: "winner", match: idx });
      } else semis.push(a ?? b);
    }
    const [a, b] = semis;
    if (a && b) {
      push({
        round: 3,
        stage: "placement",
        label: "Match pour la 5e place",
        a,
        b,
        template: "main",
        places: [5, 6],
      });
    }
    // 7e/8e : perdants des deux matchs 5–8, seulement s'ils existent tous les deux.
    const m1 = a?.kind === "winner" ? a.match : null;
    const m2 = b?.kind === "winner" ? b.match : null;
    if (m1 !== null && m2 !== null) {
      push({
        round: 3,
        stage: "placement",
        label: "Match pour la 7e place",
        a: { kind: "loser", match: m1 },
        b: { kind: "loser", match: m2 },
        template: "main",
        places: [7, 8],
      });
    }
  }
  return { matches, byes };
}

function buildPlacementAll(qualifiers: number): BracketPlan {
  const matches: PlannedFinal[] = [];
  for (let s = 1; s + 1 <= qualifiers; s += 2) {
    const place = s;
    const label = place === 1 ? "Finale" : place === 3 ? "Petite finale" : `Match pour la ${ordinal(place)} place`;
    matches.push({
      index: matches.length,
      round: 1,
      stage: place === 1 ? "main" : place === 3 ? "third" : "placement",
      label,
      a: { kind: "seed", seed: s },
      b: { kind: "seed", seed: s + 1 },
      template: place <= 3 ? "final" : "main",
      places: [place, place + 1],
    });
  }
  return { matches, byes: [] };
}

/** Poule : tous contre tous, rondes par la méthode du cercle. */
function buildPool(qualifiers: number): BracketPlan {
  const matches: PlannedFinal[] = [];
  if (qualifiers < 2) return { matches, byes: [] };
  const teams: (number | null)[] = Array.from({ length: qualifiers }, (_, i) => i + 1);
  if (teams.length % 2 === 1) teams.push(null);
  const n = teams.length;
  let ring = teams.slice(1);
  for (let round = 1; round <= n - 1; round++) {
    const row = [teams[0], ...ring];
    for (let i = 0; i < n / 2; i++) {
      const [x, y] = [row[i], row[n - 1 - i]];
      if (x === null || y === null) continue;
      matches.push({
        index: matches.length,
        round,
        stage: "pool",
        label: `Poule — ronde ${round}`,
        a: { kind: "seed", seed: Math.min(x, y) },
        b: { kind: "seed", seed: Math.max(x, y) },
        template: "main",
        places: null,
      });
    }
    ring = [ring[ring.length - 1], ...ring.slice(0, -1)];
  }
  return { matches, byes: [] };
}

/**
 * Tableau de phase finale à partir de numéros de tête de série (1..N, 1 = mieux classé).
 * Taille du tableau = puissance de 2 ≥ qualifiés ; les têtes de série sans adversaire
 * sont exemptées (`byes`) : aucune rencontre sans adversaire n'est créée.
 */
export function buildBracket(
  format: Exclude<FinalsFormat, "none" | "custom">,
  qualifiers: number,
  opts: BracketOptions,
): BracketPlan {
  switch (format) {
    case "placement_all":
      return buildPlacementAll(qualifiers);
    case "final_pool":
      return buildPool(qualifiers);
    default:
      return buildElimination(format, qualifiers, opts);
  }
}

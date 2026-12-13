import type { ScoringRule } from "./rules";

export type CoachCard = "cheh" | "coach_duel" | "double_point";

export type TeamEntry = {
  teamId: string;
  score?: number;
  success?: boolean;
  place?: number;
  winner?: boolean;
  forfeit?: boolean;
  card?: CoachCard | null;
};

export type TeamPoints = {
  teamId: string;
  points: number;
  outcome: "win" | "draw" | "loss" | "none";
  goalsFor: number | null;
  goalsAgainst: number | null;
  forfeit: boolean;
};

type Opts = { forfeitPoints: number; forfeitScore: number };

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;

/** Code d'erreur (`RESULT_INCOMPLETE`, `RESULT_INVALID`) si la saisie est inexploitable, sinon null. */
export function validateEntries(rule: ScoringRule, entries: TeamEntry[]): string | null {
  if (entries.length === 0) return "RESULT_INVALID";
  if (new Set(entries.map((e) => e.teamId)).size !== entries.length) return "RESULT_INVALID";
  if (rule.type === "versus" && entries.length !== 2) return "RESULT_INVALID";

  const present = entries.filter((e) => !e.forfeit);
  // Un duel dont l'adversaire est forfait n'a pas besoin de score (3-0 automatique).
  if (rule.type === "versus" && present.length < 2) return null;

  for (const e of present) {
    switch (rule.type) {
      case "versus":
        if (e.score === undefined) return "RESULT_INCOMPLETE";
        if (!isCount(e.score)) return "RESULT_INVALID";
        break;
      case "cooperation":
      case "contract":
        if (e.success === undefined) return "RESULT_INCOMPLETE";
        break;
      case "ranking":
        if (e.place === undefined) return "RESULT_INCOMPLETE";
        if (!Number.isInteger(e.place) || e.place < 1 || e.place > entries.length) return "RESULT_INVALID";
        break;
      case "winners":
        break;
    }
  }
  return null;
}

/** Points de classement de chaque équipe d'une rencontre, dans l'ordre de `entries`. */
export function computeMatchPoints(rule: ScoringRule, entries: TeamEntry[], opts: Opts): TeamPoints[] {
  const base = entries.map((e): TeamPoints => {
    if (e.forfeit) {
      return {
        teamId: e.teamId,
        points: opts.forfeitPoints,
        outcome: "loss",
        goalsFor: null,
        goalsAgainst: null,
        forfeit: true,
      };
    }
    return { teamId: e.teamId, points: 0, outcome: "none", goalsFor: null, goalsAgainst: null, forfeit: false };
  });

  if (rule.type === "versus" && entries.length === 2) {
    const [a, b] = entries;
    if (a.forfeit && b.forfeit) return base;
    if (a.forfeit || b.forfeit) {
      const i = a.forfeit ? 1 : 0;
      const loser = 1 - i;
      base[i] = { ...base[i], points: rule.win, outcome: "win", goalsFor: opts.forfeitScore, goalsAgainst: 0 };
      base[loser] = { ...base[loser], goalsFor: 0, goalsAgainst: opts.forfeitScore };
    } else {
      const [sa, sb] = [a.score ?? 0, b.score ?? 0];
      for (const i of [0, 1]) {
        const mine = i === 0 ? sa : sb;
        const theirs = i === 0 ? sb : sa;
        const tie = mine === theirs;
        const outcome = tie ? (rule.tieCountsAsWin ? "win" : "draw") : mine > theirs ? "win" : "loss";
        const points = outcome === "win" ? rule.win : outcome === "draw" ? rule.draw : rule.loss;
        base[i] = { ...base[i], points, outcome, goalsFor: mine, goalsAgainst: theirs };
      }
    }
  } else {
    entries.forEach((e, i) => {
      if (e.forfeit) return;
      switch (rule.type) {
        case "cooperation":
          base[i] = e.success
            ? { ...base[i], points: rule.success, outcome: "win" }
            : { ...base[i], points: rule.failure, outcome: "loss" };
          break;
        case "contract":
          base[i] = e.success
            ? { ...base[i], points: rule.fulfilled, outcome: "win" }
            : { ...base[i], points: rule.failed, outcome: "loss" };
          break;
        case "winners":
          base[i] = e.winner
            ? { ...base[i], points: rule.winner, outcome: "win" }
            : { ...base[i], points: rule.other, outcome: "none" };
          break;
        case "ranking": {
          const place = e.place ?? Number.POSITIVE_INFINITY;
          base[i] = {
            ...base[i],
            points: rule.places[place - 1] ?? rule.others,
            outcome: place === 1 ? "win" : "none",
          };
          break;
        }
        case "versus":
          break;
      }
    });
  }

  // Double point : seulement en cas de victoire. CHEH et duel des coachs n'ont aucun effet de calcul.
  return base.map((p, i) =>
    entries[i].card === "double_point" && !p.forfeit && p.outcome === "win" ? { ...p, points: p.points * 2 } : p,
  );
}

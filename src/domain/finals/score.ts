import type { FinalsConfig } from "@/domain/tournament/finals";
import type { PeriodMode } from "./templates";

export type PeriodResult = {
  mode: PeriodMode;
  scoreA: number | null;
  scoreB: number | null;
  winner: "a" | "b" | null;
};

/**
 * Score cumulé d'une rencontre : mode « score » = scores ajoutés ; « point au vainqueur » =
 * 1 point au vainqueur de la période (rien en cas d'égalité). Une période est saisie quand ses
 * deux scores le sont (mode score) ou quand elle a un vainqueur ou deux scores (point au vainqueur ;
 * deux scores égaux enregistrent une période nulle). `complete` : au moins une période, toutes saisies.
 */
export function matchScore(periods: PeriodResult[]): {
  a: number;
  b: number;
  complete: boolean;
} {
  let a = 0;
  let b = 0;
  let complete = periods.length > 0;
  for (const p of periods) {
    const scored = p.scoreA !== null && p.scoreB !== null;
    if (p.mode === "score") {
      if (scored) {
        a += p.scoreA!;
        b += p.scoreB!;
      } else complete = false;
    } else if (p.winner === "a") a += 1;
    else if (p.winner === "b") b += 1;
    else if (!scored) complete = false;
  }
  return { a, b, complete };
}

export type TieContext = {
  /** Numéros de tête de série (1 = mieux classé au préliminaire). */
  seedA: number;
  seedB: number;
  /** Vainqueur désigné par la table (mort subite, tirs au but, ou après prolongation). */
  tableWinner: "a" | "b" | null;
  /** Une période de prolongation a déjà été ajoutée. */
  extraAdded: boolean;
};

/** Vainqueur d'une rencontre à élimination (spec § 5.4) ; hors poule, jamais sans vainqueur. */
export function decideWinner(
  score: { a: number; b: number },
  rule: FinalsConfig["tieBreak"],
  ctx: TieContext,
): "a" | "b" | "needs_extra" | "needs_table" {
  if (score.a !== score.b) return score.a > score.b ? "a" : "b";
  switch (rule) {
    case "preliminary_rank":
      return ctx.seedA < ctx.seedB ? "a" : "b";
    case "sudden_death":
      return ctx.tableWinner ?? "needs_table";
    case "extra_time":
      return !ctx.extraAdded ? "needs_extra" : (ctx.tableWinner ?? "needs_table");
  }
}

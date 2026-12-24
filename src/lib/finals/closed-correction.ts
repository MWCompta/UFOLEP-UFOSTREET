/**
 * Correction d'une rencontre de phase finale après la fin du tournoi (spec module 6a § 5.4) : règles
 * pures de l'écran (`FinalMatchEntry` en mode correction), mêmes décisions que la base.
 */
import { decideWinner, matchScore } from "@/domain/finals/score";
import type { FinalsConfig } from "@/domain/tournament/finals";
import type { PublicFinalMatch } from "@/lib/finals/schemas";

type Side = "a" | "b";

export const FORFEIT_DECIDED_NOTE = "Rencontre décidée par forfait : seul le forfait peut être corrigé.";

export const UNDECIDED_MESSAGE =
  "Cette correction laisserait la rencontre sans vainqueur : corrigez le score pour qu'une équipe l'emporte.";

/**
 * Périodes corrigeables : rencontre terminée, non décidée par forfait (la base ne recalcule jamais le
 * vainqueur d'une rencontre gagnée par forfait, et une rencontre non terminée ne pourrait plus l'être).
 */
export function closedPeriodsEditable(m: Pick<PublicFinalMatch, "done" | "decidedBy">): boolean {
  return m.done && m.decidedBy !== "forfeit";
}

/**
 * Vrai si la période `idx` corrigée ainsi laisse la rencontre sans vainqueur (égalité que la règle ne
 * tranche pas) : la base refuserait (CORRECTION_FINAL_UNDECIDED). Poule finale (le nul compte) et
 * rencontre décidée par forfait (vainqueur inchangé) : jamais. Vainqueur désigné par la table conservé.
 */
export function leavesUndecided(
  m: Pick<PublicFinalMatch, "stage" | "decidedBy" | "winner" | "teamA" | "teamB" | "periods">,
  change: { idx: number; scoreA: number | null; scoreB: number | null; winnerSide: Side | null },
  tieBreak: FinalsConfig["tieBreak"],
  prelimRank: Map<string, number>,
): boolean {
  if (m.stage === "pool" || m.decidedBy === "forfeit") return false;
  const score = matchScore(
    m.periods.map((p) =>
      p.idx === change.idx
        ? { mode: p.mode, scoreA: change.scoreA, scoreB: change.scoreB, winner: change.winnerSide }
        : { mode: p.mode, scoreA: p.scoreA, scoreB: p.scoreB, winner: p.winnerSide },
    ),
  );
  const rank = (team: string | null) => (team && prelimRank.get(team)) || Number.MAX_SAFE_INTEGER;
  const kept: Side | null = m.decidedBy === "table" && m.winner !== null ? (m.winner === m.teamA ? "a" : "b") : null;
  const d = decideWinner(score, tieBreak, {
    seedA: rank(m.teamA),
    seedB: rank(m.teamB),
    tableWinner: kept,
    extraAdded: m.periods.some((p) => p.extra),
  });
  return d !== "a" && d !== "b";
}

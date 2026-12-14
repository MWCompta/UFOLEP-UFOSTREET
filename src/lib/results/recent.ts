/**
 * Derniers résultats publics d'une équipe ou d'un atelier (`RecentResults`) : les
 * rencontres d'un atelier fermé sont retirées, comme du classement et de l'écran géant.
 */
import type { RecentResultsLabels } from "./recent-labels";
import type { PublicResults } from "./schemas";

type Result = PublicResults["results"][number];

export const recentSlotKey = (r: Pick<Result, "phase" | "round" | "breakIndex">) =>
  r.phase === "rotation" ? `r${r.round}` : `b${r.breakIndex}`;

export function recentResults(
  results: Result[],
  focus: { teamId: string } | { workshopId: string },
  slots: RecentResultsLabels["slots"],
  closedWorkshopIds: readonly string[],
  limit: number,
): Result[] {
  const start = (r: Result) => slots[recentSlotKey(r)]?.start ?? "";
  const closed = new Set(closedWorkshopIds);
  return results
    .filter((r) => !closed.has(r.workshopId))
    .filter((r) =>
      "teamId" in focus ? r.teams.some((t) => t.teamId === focus.teamId) : r.workshopId === focus.workshopId,
    )
    .sort((a, b) => start(b).localeCompare(start(a)) || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

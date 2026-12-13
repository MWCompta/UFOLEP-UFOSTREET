/**
 * Libellés des derniers résultats publics (`RecentResults`) tirés de l'instantané
 * publié : équipes (n°, nom), ateliers, créneaux des tours et des blocs. Lecture
 * simple, sans calcul de résultats.
 */
import type { PublishedSchedule } from "@/lib/schedule/published";

export type RecentResultsLabels = {
  teams: { teamId: string; number: number | null; name: string }[];
  workshops: { id: string; label: string }[];
  /** Créneau d'une rencontre : `r<tour>` (rotation) ou `b<bloc>` (rupture). */
  slots: Record<string, { label: string; start: string }>;
};

export function recentResultsLabels(snapshot: PublishedSchedule["snapshot"]): RecentResultsLabels {
  const slots: RecentResultsLabels["slots"] = {};
  for (const e of snapshot.timeline) {
    if (e.round !== null) slots[`r${e.round}`] = { label: e.label, start: e.start };
    else if (e.breakIndex !== null) slots[`b${e.breakIndex}`] = { label: e.label, start: e.start };
  }
  return {
    teams: snapshot.teams.map((t) => ({ teamId: t.teamId, number: t.number, name: t.name })),
    workshops: snapshot.workshops.map((w) => ({ id: w.id, label: w.label })),
    slots,
  };
}

/**
 * Entrée du calcul de gamification (`computeGamification`) à partir des lectures publiques, dans le
 * navigateur comme sur le serveur (aucune dépendance serveur).
 */
import type { GamificationInput, GamificationSnapshot } from "@/domain/gamification/types";
import type { PublicLive } from "@/lib/live/schemas";
import { standingsSnapshot } from "@/lib/results/public-standings";
import type { PublicResults } from "@/lib/results/schemas";
import type { PublishedSchedule } from "@/lib/schedule/published";
import type { PublicGamification } from "./schemas";

/** Instantané publié réduit aux défis : tours et pauses de rupture, débuts prévus (non décalés). */
export function gamificationSnapshot(snapshot: PublishedSchedule["snapshot"]): GamificationSnapshot {
  const ruptures = new Set(snapshot.breaks.filter((b) => b.kind === "rupture").map((b) => b.breakIndex));
  return {
    slots: snapshot.timeline.flatMap((e) => {
      const kind = e.kind === "round" ? "round" : e.breakIndex !== null && ruptures.has(e.breakIndex) ? "break" : null;
      if (!kind) return [];
      return [{ dayIndex: e.dayIndex, kind, round: e.round, breakIndex: e.breakIndex, start: e.start }];
    }),
    matches: snapshot.matches.map((m) => ({
      phase: m.phase,
      round: m.round,
      breakIndex: m.breakIndex,
      workshopId: m.workshopId,
      groupId: m.groupId,
      teamIds: m.teams.map((t) => t.teamId),
    })),
    teams: snapshot.teams.map((t) => ({ teamId: t.teamId, categoryId: t.categoryId })),
    categories: snapshot.categories.map((c) => ({ id: c.id, groupId: c.groupId })),
    days: snapshot.days.map((d) => ({ dayIndex: d.dayIndex, categoryIds: d.categoryIds })),
    workshops: snapshot.workshops.map((w) => ({ id: w.id, label: w.label })),
  };
}

/** Ce que les défis lisent du déroulé (`public_live`). */
export type LiveInput = Pick<PublicLive, "launched" | "delays" | "closedWorkshopIds">;

/** `gamification` null (illisible) : ni présence, ni ateliers à score, ni retards relevés. */
export function gamificationInput({
  snapshot,
  results,
  live,
  gamification,
  closed,
}: {
  snapshot: PublishedSchedule["snapshot"];
  results: PublicResults;
  live: LiveInput | null;
  gamification: PublicGamification | null;
  closed: boolean;
}): GamificationInput {
  return {
    snapshot: gamificationSnapshot(snapshot),
    standings: standingsSnapshot(snapshot),
    results,
    live: live && { launched: live.launched, delays: live.delays, closedWorkshopIds: live.closedWorkshopIds },
    launchDelays: gamification && gamification.launchDelays,
    presence: gamification && { freeze: gamification.freeze, checks: gamification.checks },
    scoredWorkshopIds: gamification?.scoredWorkshopIds ?? [],
    closed,
  };
}

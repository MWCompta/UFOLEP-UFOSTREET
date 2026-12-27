/** Animations de l'écran géant : événements nouveaux, file et choix (spec module 8 § 10). */
import { challengePriority } from "./catalogue";
import type { CollectiveCode, GamificationState, TeamChallengeCode } from "./types";

export type ChallengeEvent =
  | { kind: "team"; code: TeamChallengeCode; teamId: string; workshopId?: string }
  | { kind: "collective"; code: CollectiveCode };

/** Délai minimal entre deux débuts d'animation. */
export const ANIMATION_GAP_MS = 180_000;
export const ANIMATION_MS = 9_000;

/**
 * Défis passés à « réussi » entre deux lectures. Au chargement (`prev` null) rien
 * n'est annoncé, pas plus qu'un défi inconnu ou non proposé à la lecture précédente
 * (données arrivées après coup) ni qu'un défi qui disparaît.
 */
export function newEvents(prev: GamificationState | null, next: GamificationState): ChallengeEvent[] {
  if (!prev) return [];
  const events: ChallengeEvent[] = [];
  for (const [teamId, challenges] of Object.entries(next.teams)) {
    for (const { code, workshopId, state } of challenges) {
      const before = prev.teams[teamId]?.find((c) => c.code === code && c.workshopId === workshopId)?.state;
      if (state === "won" && before && before !== "won") {
        events.push({ kind: "team", code, teamId, ...(workshopId ? { workshopId } : {}) });
      }
    }
  }
  for (const { code, state } of next.collective) {
    const before = prev.collective.find((c) => c.code === code)?.state;
    if (state === "won" && (before === "pending" || before === "failed")) events.push({ kind: "collective", code });
  }
  return events;
}

export type AnimationGroup = {
  kind: "team" | "collective";
  code: TeamChallengeCode | CollectiveCode;
  workshopId?: string;
  teamIds: string[];
};

/**
 * Toute la file, regroupée par défi (et atelier), par priorité puis ordre
 * d'arrivée ; rien tant que l'écran est pris ou que le délai n'est pas écoulé.
 */
export function pickAnimation(
  queue: ChallengeEvent[],
  opts: { now: number; lastStartedAt: number | null; blocked: boolean },
): { show: AnimationGroup[] | null; queue: ChallengeEvent[] } {
  const tooSoon = opts.lastStartedAt !== null && opts.now - opts.lastStartedAt < ANIMATION_GAP_MS;
  if (opts.blocked || tooSoon || queue.length === 0) return { show: null, queue };

  const groups = new Map<string, { priority: number; group: AnimationGroup }>();
  for (const event of queue) {
    const workshopId = event.kind === "team" ? event.workshopId : undefined;
    const key = `${event.kind}:${event.code}:${workshopId ?? ""}`;
    let entry = groups.get(key);
    if (!entry) {
      const group = { kind: event.kind, code: event.code, ...(workshopId ? { workshopId } : {}), teamIds: [] };
      entry = { priority: challengePriority(event), group };
      groups.set(key, entry);
    }
    // Un défi retiré puis repris pendant l'attente ne compte l'équipe qu'une fois.
    if (event.kind === "team" && !entry.group.teamIds.includes(event.teamId)) entry.group.teamIds.push(event.teamId);
  }
  const show = [...groups.values()].sort((a, b) => a.priority - b.priority).map((e) => e.group);
  return { show, queue: [] };
}

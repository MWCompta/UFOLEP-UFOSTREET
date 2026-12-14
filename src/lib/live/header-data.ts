import type { ClockTimeline } from "@/lib/live/display";
import type { PublishedSchedule } from "@/lib/schedule/published";

/** Ce que le bandeau en direct lit de l'instantané publié (envoyé au navigateur : pas de rencontres). */
export type LiveHeaderData = { timeline: ClockTimeline; days: { dayIndex: number; date: string }[] };

export function liveHeaderData(snapshot: PublishedSchedule["snapshot"]): LiveHeaderData {
  return {
    timeline: snapshot.timeline.map((e) => ({
      dayIndex: e.dayIndex,
      round: e.round,
      breakIndex: e.breakIndex,
      label: e.label,
    })),
    days: snapshot.days.map((d) => ({ dayIndex: d.dayIndex, date: d.date })),
  };
}

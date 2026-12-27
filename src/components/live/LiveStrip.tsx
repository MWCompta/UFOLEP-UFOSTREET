"use client";

import type { ClockTimeline } from "@/lib/live/display";
import { DelayBanner } from "./DelayBanner";
import { LiveClock } from "./LiveClock";
import { usePublicRefreshMs } from "./RefreshInterval";
import { useLiveFeed } from "./useLiveFeed";

const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });

/**
 * Bandeau compact du déroulé pour le staff hors table (saisie) : chrono et retard
 * du jour, lus dans le navigateur toutes les 10 s (spec § 5.5). Le jour est celui
 * de l'heure du serveur.
 */
export function LiveStrip({
  slug,
  snapshot,
}: {
  slug: string;
  snapshot: { timeline: ClockTimeline; days: { dayIndex: number; date: string }[] };
}) {
  const intervalMs = usePublicRefreshMs();
  const { live, offsetMs } = useLiveFeed(slug, { intervalMs, realtime: false });
  if (!live) return null;
  const today = snapshot.days.find((d) => d.date === parisDate.format(new Date(live.serverNow)))?.dayIndex;
  return (
    <div className="flex flex-col gap-2 border-2 border-primary/40 px-3 py-2">
      <LiveClock live={live} offsetMs={offsetMs} snapshot={snapshot} />
      {today !== undefined && <DelayBanner delays={live.delays} dayIndex={today} />}
    </div>
  );
}

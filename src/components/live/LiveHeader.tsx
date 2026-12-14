"use client";

import type { LiveHeaderData } from "@/lib/live/header-data";
import { DelayBanner } from "./DelayBanner";
import { LiveClock } from "./LiveClock";
import { useLive } from "./LiveProvider";

const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });

/**
 * Bandeau des pages publiques (spec § 5.5) : retard du jour (jour de l'heure du serveur)
 * et chrono compact. Rien tant que le déroulé n'est pas lu.
 */
export function LiveHeader({ data }: { data: LiveHeaderData }) {
  const { live, offsetMs } = useLive();
  if (!live) return null;
  const today = data.days.find((d) => d.date === parisDate.format(new Date(live.serverNow)))?.dayIndex;
  return (
    <div className="flex flex-col gap-2">
      <LiveClock live={live} offsetMs={offsetMs} snapshot={data} />
      {today !== undefined && <DelayBanner delays={live.delays} dayIndex={today} />}
    </div>
  );
}

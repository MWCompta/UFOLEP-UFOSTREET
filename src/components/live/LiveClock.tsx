"use client";

import { useEffect, useState } from "react";
import { clockView, type ClockTimeline } from "@/lib/live/display";
import type { PublicLive } from "@/lib/live/schemas";

/**
 * Chrono du créneau en cours (spec § 5.1, 5.5) : calculé localement chaque seconde
 * à partir de l'état lu (`public_live`) et de l'heure du serveur (horloge locale
 * corrigée de `offsetMs`). Libellé du créneau, phase (« Jeu » / « Changement de
 * station »), temps restant ; « En attente du lancement » avant tout créneau, « En
 * attente du tour suivant » une fois le créneau terminé.
 * Rien tant que le déroulé n'est pas lu.
 */
export function LiveClock({
  live,
  offsetMs,
  snapshot,
  size = "compact",
}: {
  live: PublicLive | null;
  offsetMs: number;
  snapshot: { timeline: ClockTimeline };
  size?: "compact" | "large";
}) {
  const [localNow, setLocalNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setLocalNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, []);

  if (!live) return null;
  const view = clockView(live.state, snapshot.timeline, new Date(localNow + offsetMs));

  if (size === "large")
    return (
      <div role="timer" aria-label="Chronomètre" className="flex flex-col items-center gap-1 text-center">
        {view.waiting ? (
          <p className="font-heading text-4xl">{view.text}</p>
        ) : (
          <>
            <p className="font-heading text-3xl">
              {view.label} · {view.phase}
              {view.paused && " · en pause"}
            </p>
            <p className="font-heading text-8xl leading-none tabular-nums">{view.time}</p>
          </>
        )}
      </div>
    );

  return (
    <p role="timer" aria-label="Chronomètre" className="flex flex-wrap items-baseline gap-x-2 text-sm">
      {view.waiting ? (
        <span className="text-muted">{view.text}</span>
      ) : (
        <>
          <span className="font-semibold">{view.label}</span>
          <span>{view.phase}</span>
          <span className="font-heading text-lg tabular-nums">{view.time}</span>
          {view.paused && <span className="text-muted">en pause</span>}
        </>
      )}
    </p>
  );
}

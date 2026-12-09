"use client";

import { useEffect, useState } from "react";
import { SitePlanView, type PlanMarker } from "@/components/site-plan/SitePlanView";
import { nextStepIndex, type ItineraryStep } from "@/lib/schedule/views";
import { stepText } from "./TeamItinerary";

type Plan = { imageUrl: string | null; markers: (PlanMarker & { number?: number })[] };

/**
 * Prochaine station de l'équipe, calculée après montage (le rendu serveur n'affiche rien de daté),
 * rafraîchie chaque minute. Le plan surligne l'atelier de cette station.
 */
export function NextStation({ steps, plan }: { steps: ItineraryStep[]; plan: Plan }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);

  const idx = now ? nextStepIndex(steps, now) : null;
  // Prochaine rencontre à partir du pas en cours (pas de repos ni de pause).
  const station = idx === null ? null : (steps.slice(idx).find((s) => s.status === "match") ?? null);
  const hh = (iso: string) => iso.slice(11, 16);

  return (
    <>
      <p
        role="status"
        aria-live="polite"
        className="rounded border-2 border-text bg-accent px-3 py-2 font-semibold text-text"
      >
        {now === null
          ? "Calcul de la prochaine station…"
          : station
            ? `Prochaine station : ${hh(station.slot.start)}, ${stepText(station)}`
            : "Plus de station prévue."}
      </p>
      {plan.imageUrl && (
        <section aria-labelledby="plan" className="flex flex-col gap-2">
          <h2 id="plan" className="text-2xl">
            Plan du site
          </h2>
          <SitePlanView
            imageUrl={plan.imageUrl}
            markers={plan.markers}
            highlightId={station?.workshopId ?? undefined}
          />
        </section>
      )}
    </>
  );
}

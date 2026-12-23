"use client";

import { ClosedWorkshop, useWorkshopClosed } from "@/components/live/ClosedWorkshop";
import { ShiftedTime } from "@/components/live/ShiftedTime";
import type { ItineraryStep } from "@/lib/schedule/views";

const hhmm = (iso: string) => iso.slice(11, 16);

/** Phrase décrivant un pas (sans l'horaire) ; atelier fermé : « atelier fermé » à la suite. */
export function stepText(st: ItineraryStep, closed = false): string {
  if (st.status === "break") return st.slot.title;
  if (st.status === "rest") return "Repos";
  const where = `${st.workshopLabel ?? ""}${st.locationLabel ? ` (${st.locationLabel})` : ""}`;
  let text = where;
  if (st.passage) text = `${where}, passage n° ${st.passage.order}${st.passage.at ? ` à ${hhmm(st.passage.at)}` : ""}`;
  else if (st.opponents.length > 0) text = `${where}, contre ${st.opponents.join(", ")}`;
  return closed ? `${text} (atelier fermé)` : text;
}

/** Même description, avec l'heure de passage décalée du retard et l'atelier fermé barré. */
function StepDescription({ st }: { st: ItineraryStep }) {
  if (st.status !== "match") return <>{stepText(st)}</>;
  const where = `${st.workshopLabel ?? ""}${st.locationLabel ? ` (${st.locationLabel})` : ""}`;
  return (
    <>
      <ClosedWorkshop workshopId={st.workshopId}>{where}</ClosedWorkshop>
      {st.passage ? (
        <>
          , passage n° {st.passage.order}
          {st.passage.at && (
            <>
              {" "}
              à <ShiftedTime iso={st.passage.at} dayIndex={st.slot.dayIndex} />
            </>
          )}
        </>
      ) : (
        st.opponents.length > 0 && <>, contre {st.opponents.join(", ")}</>
      )}
    </>
  );
}

function Step({ st }: { st: ItineraryStep }) {
  const closed = useWorkshopClosed(st.status === "match" ? st.workshopId : null);
  return (
    <li
      className={`flex gap-3 rounded border px-3 py-2 ${
        closed
          ? "border-primary bg-surface text-muted"
          : st.status === "match"
            ? "border-text bg-background"
            : "border-muted bg-surface text-muted"
      }`}
    >
      <span className="font-heading text-lg whitespace-nowrap">
        <ShiftedTime iso={st.slot.start} dayIndex={st.slot.dayIndex} />
      </span>
      <span className={st.status === "match" ? "font-semibold" : undefined}>
        {st.slot.kind === "round" && <span className="block text-xs font-normal text-muted">{st.slot.title}</span>}
        {st.groupLabel && <span className="block text-xs font-normal text-muted">{st.groupLabel}</span>}
        <StepDescription st={st} />
      </span>
    </li>
  );
}

/** Parcours d'une équipe, jour par jour (ordre chronologique), heures décalées du retard. */
export function TeamItinerary({ steps }: { steps: ItineraryStep[] }) {
  const days = [...new Set(steps.map((s) => s.slot.dayIndex))];
  return (
    <div className="flex flex-col gap-4">
      {days.map((d) => (
        <section key={d} aria-labelledby={`parcours-jour-${d}`} className="flex flex-col gap-2">
          {days.length > 1 && (
            <h2 id={`parcours-jour-${d}`} className="text-2xl">
              Jour {d}
            </h2>
          )}
          <ol className="flex flex-col gap-2">
            {steps
              .filter((s) => s.slot.dayIndex === d)
              .map((st, i) => (
                <Step key={i} st={st} />
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

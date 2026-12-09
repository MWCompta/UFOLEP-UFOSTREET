import type { ItineraryStep } from "@/lib/schedule/views";

const hhmm = (iso: string) => iso.slice(11, 16);

/** Phrase décrivant un pas (sans l'horaire) ; null si l'équipe n'a rien à faire. */
export function stepText(st: ItineraryStep): string {
  if (st.status === "break") return st.slot.title;
  if (st.status === "rest") return "Repos";
  const where = `${st.workshopLabel ?? ""}${st.locationLabel ? ` (${st.locationLabel})` : ""}`;
  if (st.passage) return `${where}, passage n° ${st.passage.order}${st.passage.at ? ` à ${hhmm(st.passage.at)}` : ""}`;
  if (st.opponents.length > 0) return `${where}, contre ${st.opponents.join(", ")}`;
  return where;
}

/** Parcours d'une équipe, jour par jour (ordre chronologique). */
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
                <li
                  key={i}
                  className={`flex gap-3 rounded border px-3 py-2 ${
                    st.status === "match" ? "border-text bg-background" : "border-muted bg-surface text-muted"
                  }`}
                >
                  <span className="font-heading text-lg whitespace-nowrap">{hhmm(st.slot.start)}</span>
                  <span className={st.status === "match" ? "font-semibold" : undefined}>
                    {st.slot.kind === "round" && (
                      <span className="block text-xs font-normal text-muted">{st.slot.title}</span>
                    )}
                    {stepText(st)}
                  </span>
                </li>
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

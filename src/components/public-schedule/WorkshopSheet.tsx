"use client";

import { useWorkshopClosed } from "@/components/live/ClosedWorkshop";
import { ShiftedTime } from "@/components/live/ShiftedTime";
import type { workshopSheet } from "@/lib/schedule/views";

type Sheet = NonNullable<ReturnType<typeof workshopSheet>>;

/** Fiche publique d'un atelier : qui joue quand (heures décalées du retard). Aucune donnée d'éducateur·rice. */
export function WorkshopSheet({ workshopId, steps }: { workshopId: string; steps: Sheet["steps"] }) {
  const closed = useWorkshopClosed(workshopId);
  const days = [...new Set(steps.map((s) => s.slot.dayIndex))];
  return (
    <div className="flex flex-col gap-4">
      {days.map((d) => (
        <section key={d} className="flex flex-col gap-2" aria-label={`Jour ${d}`}>
          {days.length > 1 && <h2 className="text-2xl">Jour {d}</h2>}
          <ol className="flex flex-col gap-2">
            {steps
              .filter((s) => s.slot.dayIndex === d)
              .map((st, i) => (
                <li
                  key={i}
                  className={`flex gap-3 rounded border px-3 py-2 ${
                    st.matches.length > 0 || st.note ? "border-text" : "border-muted bg-surface text-muted"
                  }`}
                >
                  <span className="font-heading text-lg whitespace-nowrap">
                    <ShiftedTime iso={st.slot.start} dayIndex={st.slot.dayIndex} />
                  </span>
                  <span>
                    <span className="block text-xs text-muted">{st.slot.title}</span>
                    {st.matches.length === 0 ? (
                      <span className={st.note ? "block font-semibold" : undefined}>
                        {st.note ?? (st.slot.kind === "break" ? "" : "Pas de rencontre")}
                      </span>
                    ) : (
                      st.matches.map((m, j) => (
                        <span key={j} className={`block font-semibold ${closed ? "text-muted line-through" : ""}`}>
                          {m.groupLabel && <span className="block text-xs font-normal text-muted">{m.groupLabel}</span>}
                          {m.teams.map((t, k) => (
                            <span key={k}>
                              {k > 0 && " contre "}
                              {t}
                              {m.plannedAt[k] && (
                                <>
                                  {" ("}
                                  <ShiftedTime iso={m.plannedAt[k]!} dayIndex={st.slot.dayIndex} />
                                  {")"}
                                </>
                              )}
                            </span>
                          ))}
                        </span>
                      ))
                    )}
                  </span>
                </li>
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

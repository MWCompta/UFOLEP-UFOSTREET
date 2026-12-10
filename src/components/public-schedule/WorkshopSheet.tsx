import type { workshopSheet } from "@/lib/schedule/views";

const hhmm = (iso: string) => iso.slice(11, 16);
type Sheet = NonNullable<ReturnType<typeof workshopSheet>>;

/** Fiche publique d'un atelier : qui joue quand. Aucune donnée d'éducateur·rice. */
export function WorkshopSheet({ steps }: { steps: Sheet["steps"] }) {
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
                  <span className="font-heading text-lg whitespace-nowrap">{hhmm(st.slot.start)}</span>
                  <span>
                    <span className="block text-xs text-muted">{st.slot.title}</span>
                    {st.matches.length === 0 ? (
                      <span className={st.note ? "block font-semibold" : undefined}>
                        {st.note ?? (st.slot.kind === "break" ? "" : "Pas de rencontre")}
                      </span>
                    ) : (
                      st.matches.map((m, j) => (
                        <span key={j} className="block font-semibold">
                          {m.teams
                            .map((t, k) => (m.plannedAt[k] ? `${t} (${hhmm(m.plannedAt[k]!)})` : t))
                            .join(" contre ")}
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

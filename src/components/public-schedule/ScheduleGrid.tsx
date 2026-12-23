import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { ClosedWorkshop } from "@/components/live/ClosedWorkshop";
import { ShiftedRange } from "@/components/live/ShiftedTime";
import { globalGrid } from "@/lib/schedule/views";
import type { PublishedSchedule } from "@/lib/schedule/published";

const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const formatDay = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return dayFormat.format(new Date(Date.UTC(y, m - 1, d)));
};

/** Grille globale par jour : une ligne par créneau, une colonne par atelier. Seule la grille défile. */
export function ScheduleGrid({
  snapshot,
  categoryId,
}: {
  snapshot: PublishedSchedule["snapshot"];
  categoryId: string | null;
}) {
  const { days } = globalGrid(snapshot, categoryId);
  return (
    <div className="flex flex-col gap-6">
      {days.map((day) => (
        <section key={day.dayIndex} aria-labelledby={`jour-${day.dayIndex}`} className="flex flex-col gap-2">
          <h2 id={`jour-${day.dayIndex}`} className="text-2xl capitalize">
            Jour {day.dayIndex} : {formatDay(day.date)}
          </h2>
          <div
            className="max-w-full overflow-x-auto rounded border border-muted"
            role="region"
            aria-label={`Grille du jour ${day.dayIndex}, défilement horizontal`}
            tabIndex={0}
          >
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr className="bg-surface">
                  <th scope="col" className="sticky left-0 bg-surface px-2 py-2 text-left">
                    Horaire
                  </th>
                  {day.workshops.map((w) => (
                    <th key={w.id} scope="col" className="min-w-36 px-2 py-2 text-left">
                      <ClosedWorkshop workshopId={w.id}>{w.label}</ClosedWorkshop>
                      {w.locationLabel && <span className="block font-normal text-muted">{w.locationLabel}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {day.rows.map((row, i) =>
                  row.slot.kind === "break" ? (
                    <tr key={i} className="border-t border-muted bg-surface">
                      <th scope="row" className="sticky left-0 bg-surface px-2 py-2 text-left whitespace-nowrap">
                        <ShiftedRange start={row.slot.start} end={row.slot.end} dayIndex={day.dayIndex} />
                      </th>
                      <td colSpan={Math.max(day.workshops.length, 1)} className="px-2 py-2 font-semibold">
                        {row.slot.title}
                      </td>
                    </tr>
                  ) : (
                    <tr key={i} className="border-t border-muted align-top">
                      <th scope="row" className="sticky left-0 bg-background px-2 py-2 text-left whitespace-nowrap">
                        <ShiftedRange start={row.slot.start} end={row.slot.end} dayIndex={day.dayIndex} />
                        <span className="block font-normal text-muted">{row.slot.title}</span>
                      </th>
                      {day.workshops.map((w) => (
                        <td key={w.id} className="px-2 py-2">
                          {(row.cells[w.id] ?? []).length === 0 ? (
                            <span aria-label="aucune rencontre">-</span>
                          ) : (
                            row.cells[w.id].map((m, j) => (
                              <div key={j}>
                                {m.groupLabel && <span className="block text-xs font-semibold text-muted">{m.groupLabel}</span>}
                                <ul className="flex flex-col gap-0.5">
                                  {m.teams.map((t, k) => (
                                    <li key={k}>
                                      {t.label}
                                      {t.category && <CategoryBadge {...t.category} />}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ))
                          )}
                        </td>
                      ))}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

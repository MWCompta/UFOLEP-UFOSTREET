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
          <h2 id={`jour-${day.dayIndex}`} className="font-heading text-3xl leading-none font-normal capitalize">
            Jour {day.dayIndex} : {formatDay(day.date)}
          </h2>
          <div
            className="max-w-full overflow-x-auto border-2 border-primary bg-background focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent"
            role="region"
            aria-label={`Grille du jour ${day.dayIndex}, défilement horizontal`}
            tabIndex={0}
          >
            <table className="min-w-full border-collapse text-sm">
              <thead>
                <tr className="bg-secondary text-on-secondary">
                  <th scope="col" className="sticky left-0 bg-secondary px-2 py-2 text-left">
                    Horaire
                  </th>
                  {day.workshops.map((w) => (
                    <th key={w.id} scope="col" className="min-w-36 px-2 py-2 text-left">
                      <ClosedWorkshop workshopId={w.id}>{w.label}</ClosedWorkshop>
                      {w.locationLabel && <span className="block font-normal">{w.locationLabel}</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {day.rows.map((row, i) =>
                  row.slot.kind === "break" ? (
                    <tr key={i} className="border-t-2 border-primary/20 bg-paper">
                      <th scope="row" className="sticky left-0 bg-paper px-2 py-2 text-left whitespace-nowrap">
                        <ShiftedRange start={row.slot.start} end={row.slot.end} dayIndex={day.dayIndex} />
                      </th>
                      <td colSpan={Math.max(day.workshops.length, 1)} className="px-2 py-2 font-semibold">
                        {row.slot.title}
                      </td>
                    </tr>
                  ) : (
                    <tr key={i} className="border-t-2 border-primary/20 align-top">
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

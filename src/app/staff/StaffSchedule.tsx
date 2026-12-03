"use client";

import { useMemo, useState } from "react";
import { Field, Select } from "@/components/ui/Field";
import { publishedDays, type PublishedSchedule } from "@/lib/schedule/published";
import { BREAK_KIND_LABELS } from "@/lib/schedule/labels";
import type { BreakKind } from "@/domain/schedule/types";

const dayFormat = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const publishedFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

function formatDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return dayFormat.format(new Date(Date.UTC(y, m - 1, d)));
}

/** Heure murale : les ISO de l'instantané portent déjà le décalage de Paris. */
const hhmm = (iso: string) => iso.slice(11, 16);

const entryTitle = (kind: string, label: string) =>
  kind === "round" ? label : `${BREAK_KIND_LABELS[kind as BreakKind] ?? "Bloc"} : ${label}`;

/** Planning publié, en lecture seule : un jour à la fois, filtrable par atelier. */
export function StaffSchedule({ schedule }: { schedule: PublishedSchedule }) {
  const { snapshot } = schedule;
  const [workshopId, setWorkshopId] = useState("");
  const days = useMemo(() => publishedDays(snapshot, workshopId || null), [snapshot, workshopId]);
  const [dayIndex, setDayIndex] = useState(days[0]?.dayIndex ?? 1);
  const day = days.find((d) => d.dayIndex === dayIndex) ?? days[0];
  const workshops = [...snapshot.workshops].sort((a, b) => a.label.localeCompare(b.label, "fr"));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted">
        Version {schedule.version} publiée le {publishedFormat.format(new Date(schedule.publishedAt))}.
      </p>
      {days.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Jour affiché">
          {days.map((d) => (
            <button
              key={d.dayIndex}
              type="button"
              aria-pressed={d.dayIndex === day?.dayIndex}
              onClick={() => setDayIndex(d.dayIndex)}
              className={`rounded border border-primary px-3 py-2 text-sm font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                d.dayIndex === day?.dayIndex ? "bg-primary text-on-primary" : "text-primary"
              }`}
            >
              Jour {d.dayIndex} — {formatDay(d.date)}
            </button>
          ))}
        </div>
      )}
      <div className="max-w-sm">
        <Field label="Atelier">
          <Select value={workshopId} onChange={(e) => setWorkshopId(e.target.value)}>
            <option value="">Tous les ateliers</option>
            {workshops.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
                {w.locationLabel ? ` (${w.locationLabel})` : ""}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {!day ? (
        <p role="status" className="text-sm">
          Aucun jour au planning.
        </p>
      ) : (
        <section aria-label={`Jour ${day.dayIndex} — ${formatDay(day.date)}`} className="flex flex-col gap-2">
          {days.length === 1 && (
            <h4 className="font-semibold">
              Jour {day.dayIndex} — {formatDay(day.date)}
            </h4>
          )}
          {day.entries.length === 0 && <p className="text-sm">Rien de prévu ce jour-là.</p>}
          <ol className="flex flex-col gap-2">
            {day.entries.map((e, i) => (
              <li
                key={i}
                className={`rounded border p-2 text-sm ${e.kind === "round" ? "border-muted bg-background" : "border-dashed border-muted bg-surface"}`}
              >
                <p className="font-semibold">
                  <span className="font-mono">
                    {hhmm(e.start)}
                    {e.start !== e.end ? `–${hhmm(e.end)}` : ""}
                  </span>{" "}
                  · {entryTitle(e.kind, e.label)}
                </p>
                {e.kind === "round" && e.matches.length === 0 && (
                  <p className="text-muted">{workshopId ? "Atelier libre à ce tour." : "Aucune rencontre."}</p>
                )}
                {e.matches.length > 0 && (
                  <ul className="mt-1 flex flex-col gap-1">
                    {e.matches.map((m, k) => (
                      <li key={k} className="border-t border-muted pt-1 first:border-t-0 first:pt-0">
                        {!workshopId && (
                          <span className="block font-medium">
                            {m.workshopLabel}
                            {m.locationLabel ? ` · ${m.locationLabel}` : ""}
                          </span>
                        )}
                        <span className="block text-xs text-muted">{m.categoryLabel}</span>
                        {m.teams.some((t) => t.plannedAt) ? (
                          <ol className="flex flex-col">
                            {m.teams.map((t, n) => (
                              <li key={n}>
                                <span className="font-mono">{t.plannedAt ? hhmm(t.plannedAt) : "—"}</span> {t.label}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <span className="block">
                            {m.teams.map((t) => t.label).join(e.kind === "round" ? " contre " : " · ")}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

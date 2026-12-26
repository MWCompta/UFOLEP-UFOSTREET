"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, Select, TextInput } from "@/components/ui/Field";
import type { PlayGroup } from "@/domain/schedule/groups";
import { computeTimeline, dayOverrun } from "@/domain/schedule/timeline";
import type {
  BreakKind,
  RuptureFormat,
  ScheduleBreak,
  ScheduleDay,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";
import { dayRoundRanges, normalizeBreaks, normalizeBreaksWithOrder, type RuptureOverrun } from "@/lib/schedule/build";
import { BREAK_KIND_LABELS, RUPTURE_FORMAT_LABELS, timelineEntryTitle } from "@/lib/schedule/labels";
import { dayCategoriesLabel, groupNames } from "@/lib/tournaments/play-groups";
import { NOTICE } from "@/components/ui/Notice";

const DEFAULT_MINUTES: Record<BreakKind, number> = {
  rupture: 15,
  story: 0,
  show: 15,
  ceremony: 15,
  snack: 20,
  pause: 10,
  finals: 60,
};

const ADDABLE: { kind: BreakKind; label: string }[] = [
  { kind: "rupture", label: "Ajouter une rupture" },
  { kind: "show", label: "Ajouter un show" },
  { kind: "ceremony", label: "Ajouter une inauguration" },
  { kind: "snack", label: "Ajouter un goûter" },
  { kind: "pause", label: "Ajouter une pause" },
  { kind: "story", label: "Ajouter un 11 Story" },
  { kind: "finals", label: "Ajouter une phase finale" },
];

const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return dateFormat.format(new Date(Date.UTC(y, m - 1, d)));
}

/** Heure murale (les ISO du déroulé portent déjà le décalage de Paris). */
export const hhmm = (iso: string) => iso.slice(11, 16);

/**
 * Liste des blocs du déroulé (ruptures, 11 Story, shows, inauguration,
 * goûter, pauses, phase finale) : ajout, ordre dans un même créneau, suppression, et pour
 * une rupture l'atelier et le format (pré-réglé par l'activité).
 */
export function BreaksEditor({
  days,
  breaks,
  workshops,
  onChange,
}: {
  days: ScheduleDay[];
  breaks: ScheduleBreak[];
  workshops: WorkshopRef[];
  onChange: (breaks: ScheduleBreak[]) => void;
}) {
  const idPrefix = useId();
  const ranges = dayRoundRanges(days);
  const ruptureWorkshops = workshops.filter((w) => w.isRupture);
  const sorted = normalizeBreaks(days, breaks);

  // Clé stable par bloc (le bloc n'a pas d'identifiant) : elle suit le bloc
  // quand il change de place, pour que le focus reste sur le bon champ.
  const [keyState, setKeyState] = useState(() => ({ keys: sorted.map((_, i) => `bloc-${i}`), next: sorted.length }));
  let keys = keyState.keys;
  if (keys.length !== sorted.length) {
    // Blocs remplacés de l'extérieur (annulation, régénération) : nouvelles clés.
    keys = sorted.map((_, i) => `bloc-${keyState.next + i}`);
    setKeyState({ keys, next: keyState.next + sorted.length });
  }

  /** `nextKeys[i]` = clé du bloc `next[i]` ; les clés suivent le tri. */
  const commit = (next: ScheduleBreak[], nextKeys: string[]) => {
    const normalized = normalizeBreaksWithOrder(days, next);
    setKeyState((s) => ({ keys: normalized.order.map((i) => nextKeys[i]), next: s.next + 1 }));
    onChange(normalized.breaks);
  };
  const update = (index: number, patch: Partial<ScheduleBreak>) =>
    commit(
      sorted.map((b, i) => (i === index ? { ...b, ...patch } : b)),
      keys,
    );
  const sameSlot = (a: ScheduleBreak, b: ScheduleBreak) => a.dayIndex === b.dayIndex && a.afterRound === b.afterRound;

  function swap(i: number, j: number) {
    const next = [...sorted];
    const nextKeys = [...keys];
    [next[i], next[j]] = [
      { ...next[j], sortOrder: next[i].sortOrder },
      { ...next[i], sortOrder: next[j].sortOrder },
    ];
    [nextKeys[i], nextKeys[j]] = [nextKeys[j], nextKeys[i]];
    commit(next, nextKeys);
  }

  function setKind(index: number, kind: BreakKind) {
    const b = sorted[index];
    const { workshopId: _w, ruptureFormat: _f, ...rest } = b;
    void _w;
    void _f;
    if (kind === "rupture") {
      const w = ruptureWorkshops[0];
      if (!w) return;
      commit(
        sorted.map((x, i) =>
          i === index ? { ...rest, kind, label: w.label, workshopId: w.id, ruptureFormat: w.ruptureFormat } : x,
        ),
        keys,
      );
    } else {
      commit(
        sorted.map((x, i) => (i === index ? { ...rest, kind } : x)),
        keys,
      );
    }
  }

  function add(kind: BreakKind) {
    const day = days[0];
    if (!day) return;
    const range = ranges.get(day.dayIndex)!;
    const w = kind === "rupture" ? ruptureWorkshops[0] : undefined;
    if (kind === "rupture" && !w) return;
    commit(
      [
        ...sorted,
        {
          dayIndex: day.dayIndex,
          afterRound: Math.floor((range.r0 + range.r1) / 2),
          kind,
          label: w ? w.label : BREAK_KIND_LABELS[kind].replace(/ \(.*\)$/, ""),
          minutes: w ? w.durationMinutes : DEFAULT_MINUTES[kind],
          sortOrder: sorted.length,
          ...(w ? { workshopId: w.id, ruptureFormat: w.ruptureFormat } : {}),
        },
      ],
      [...keys, `bloc-${keyState.next}`],
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {sorted.length === 0 && (
        <p className="text-sm text-muted">Aucun bloc : la rotation s&apos;enchaîne sans pause.</p>
      )}
      <ol className="flex flex-col gap-2">
        {sorted.map((b, i) => {
          const range = ranges.get(b.dayIndex) ?? { r0: 0, r1: 0 };
          const positions = Array.from({ length: range.r1 - range.r0 + 1 }, (_, k) => range.r0 + k);
          const legend = `Bloc ${i + 1} : ${b.label || BREAK_KIND_LABELS[b.kind]}`;
          return (
            <li key={keys[i]} className="border-2 border-l-8 border-primary border-l-secondary bg-background p-3">
              <fieldset className="flex flex-col gap-2">
                <legend className="font-heading text-xl leading-none tracking-wide">{legend}</legend>
                <div className="grid gap-2 md:grid-cols-3">
                  <Field label="Type">
                    <Select value={b.kind} onChange={(e) => setKind(i, e.target.value as BreakKind)}>
                      {(Object.keys(BREAK_KIND_LABELS) as BreakKind[]).map((k) => (
                        <option key={k} value={k} disabled={k === "rupture" && ruptureWorkshops.length === 0}>
                          {BREAK_KIND_LABELS[k]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Libellé">
                    <TextInput value={b.label} maxLength={120} onChange={(e) => update(i, { label: e.target.value })} />
                  </Field>
                  <Field
                    label="Durée (minutes)"
                    hint={b.minutes === 0 ? "0 : en parallèle, sans décaler les horaires." : undefined}
                  >
                    <TextInput
                      type="number"
                      min={0}
                      max={480}
                      value={b.minutes}
                      onChange={(e) => update(i, { minutes: clampInt(e.target.value, 0, 480) })}
                    />
                  </Field>
                  {days.length > 1 && (
                    <Field label="Jour">
                      <Select
                        value={b.dayIndex}
                        onChange={(e) => {
                          const dayIndex = Number(e.target.value);
                          update(i, { dayIndex, afterRound: ranges.get(dayIndex)?.r0 ?? 0 });
                        }}
                      >
                        {days.map((d) => (
                          <option key={d.dayIndex} value={d.dayIndex}>
                            Jour {d.dayIndex} ({formatDay(d.date)})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <Field label="Place dans le déroulé">
                    <Select value={b.afterRound} onChange={(e) => update(i, { afterRound: Number(e.target.value) })}>
                      {positions.map((r) => (
                        <option key={r} value={r}>
                          {r === range.r0 ? "Début de journée" : `Après le tour ${r}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {b.kind === "rupture" && (
                    <>
                      <Field label="Atelier de rupture">
                        <Select
                          value={b.workshopId ?? ""}
                          onChange={(e) => {
                            const w = ruptureWorkshops.find((x) => x.id === e.target.value);
                            if (w) update(i, { workshopId: w.id, ruptureFormat: w.ruptureFormat, label: w.label });
                          }}
                        >
                          {ruptureWorkshops.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label="Format">
                        <Select
                          value={b.ruptureFormat ?? "together"}
                          onChange={(e) => update(i, { ruptureFormat: e.target.value as RuptureFormat })}
                        >
                          {(Object.keys(RUPTURE_FORMAT_LABELS) as RuptureFormat[]).map((f) => (
                            <option key={f} value={f}>
                              {RUPTURE_FORMAT_LABELS[f]}
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={i === 0 || !sameSlot(sorted[i - 1], b)}
                    aria-label={`Placer avant le bloc précédent : ${legend}`}
                    onClick={() => swap(i, i - 1)}
                  >
                    Monter
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={i === sorted.length - 1 || !sameSlot(sorted[i + 1], b)}
                    aria-label={`Placer après le bloc suivant : ${legend}`}
                    onClick={() => swap(i, i + 1)}
                  >
                    Descendre
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    aria-label={`Supprimer ${legend}`}
                    onClick={() =>
                      commit(
                        sorted.filter((_, k) => k !== i),
                        keys.filter((_, k) => k !== i),
                      )
                    }
                  >
                    Supprimer
                  </Button>
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2" aria-labelledby={`${idPrefix}-add`}>
        <span id={`${idPrefix}-add`} className="sr-only">
          Ajouter un bloc au déroulé
        </span>
        {ADDABLE.map((a) => (
          <Button
            key={a.kind}
            type="button"
            variant="secondary"
            disabled={a.kind === "rupture" && ruptureWorkshops.length === 0}
            onClick={() => add(a.kind)}
          >
            {a.label}
          </Button>
        ))}
      </div>
      {ruptureWorkshops.length === 0 && (
        <p className="text-xs text-muted">
          Aucun atelier de rupture dans ce tournoi : ajoutez-en dans l&apos;onglet Ateliers.
        </p>
      )}
    </div>
  );
}

function clampInt(value: string, min: number, max: number): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/**
 * Déroulé éditable : durée d'un tour, horaires de chaque jour, blocs ;
 * horaires calculés de chaque tour, bloc et passage ; alerte de
 * dépassement de l'heure de fin avec ses deux propositions.
 */
export function TimelineEditor({
  draft,
  startsOn,
  endsOn,
  teams,
  workshops,
  categories,
  groups = [],
  overruns,
  onChange,
  onRemoveRounds,
}: {
  draft: ScheduleDraft;
  startsOn: string;
  endsOn: string;
  teams: TeamRef[];
  workshops: WorkshopRef[];
  categories: { id: string; label: string }[];
  /** Groupes fusionnés (une catégorie absente forme un groupe seul de même identifiant). */
  groups?: PlayGroup[];
  overruns: RuptureOverrun[];
  onChange: (draft: ScheduleDraft) => void;
  /** Retire des tours d'un jour : la rotation doit être régénérée. */
  onRemoveRounds: (dayIndex: number, roundCount: number) => void;
}) {
  const timeline = computeTimeline(draft);
  const teamById = new Map(teams.map((t) => [t.id, t]));
  // Nom du groupe d'une rencontre : la catégorie, ou « Mixte + Féminine » pour un groupe fusionné.
  const groupLabel = groupNames(categories, groups);
  const teamLabel = (id: string) => {
    const t = teamById.get(id);
    return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe inconnue";
  };
  const setDay = (dayIndex: number, patch: Partial<ScheduleDay>) =>
    onChange({ ...draft, days: draft.days.map((d) => (d.dayIndex === dayIndex ? { ...d, ...patch } : d)) });

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="duree-tour" className="flex flex-col gap-2">
        <h3 id="duree-tour" className="font-heading text-2xl leading-none tracking-wide">
          Durée d&apos;un tour
        </h3>
        <div className="max-w-xs">
          <Field label="Durée d'un tour (minutes)" hint="Temps de jeu de l'atelier le plus long + changement.">
            <TextInput
              type="number"
              min={1}
              max={240}
              value={draft.roundMinutes}
              onChange={(e) => onChange({ ...draft, roundMinutes: clampInt(e.target.value, 1, 240) })}
            />
          </Field>
        </div>
      </section>

      {draft.days.map((day) => {
        const overrun = dayOverrun(draft, day.dayIndex);
        const entries = timeline.filter((e) => e.dayIndex === day.dayIndex);
        const end = entries.length > 0 ? hhmm(entries[entries.length - 1].end) : day.startTime;
        const headingId = `jour-${day.dayIndex}`;
        return (
          <section
            key={day.dayIndex}
            aria-labelledby={headingId}
            className="flex flex-col gap-3 border-2 border-primary bg-background p-4"
          >
            <h3 id={headingId} className="font-heading text-2xl leading-none tracking-wide">
              Jour {day.dayIndex} — {formatDay(day.date)}
            </h3>
            <div className="grid gap-2 md:grid-cols-3">
              <Field label="Date">
                <TextInput
                  type="date"
                  min={startsOn}
                  max={endsOn}
                  value={day.date}
                  onChange={(e) => e.target.value && setDay(day.dayIndex, { date: e.target.value })}
                />
              </Field>
              <Field label="Heure de début">
                <TextInput
                  type="time"
                  value={day.startTime}
                  onChange={(e) => e.target.value && setDay(day.dayIndex, { startTime: e.target.value })}
                />
              </Field>
              <Field label="Heure de fin souhaitée" hint="Facultatif.">
                <TextInput
                  type="time"
                  value={day.targetEndTime ?? ""}
                  onChange={(e) => setDay(day.dayIndex, { targetEndTime: e.target.value || null })}
                />
              </Field>
            </div>
            <p className="text-sm">
              {day.roundCount} tour{day.roundCount > 1 ? "s" : ""} de rotation
              {day.categoryIds ? ` · catégories : ${dayCategoriesLabel(day.categoryIds, categories, groups)}` : ""} ·
              fin prévue à <strong>{end}</strong>
            </p>
            {overrun && (
              <div
                role="alert"
                className="flex flex-col gap-2 border-2 border-l-8 border-accent bg-background px-4 py-3 text-sm"
              >
                <p>
                  La journée finit à {overrun.endTime}, soit {overrun.overMinutes} min après l&apos;heure de fin
                  souhaitée ({day.targetEndTime}).
                </p>
                <div className="flex flex-wrap gap-2">
                  {overrun.suggestions.roundMinutes !== null && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => onChange({ ...draft, roundMinutes: overrun.suggestions.roundMinutes! })}
                    >
                      Réduire la durée d&apos;un tour à {overrun.suggestions.roundMinutes} min
                    </Button>
                  )}
                  {overrun.suggestions.roundsToRemove > 0 && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => onRemoveRounds(day.dayIndex, day.roundCount - overrun.suggestions.roundsToRemove)}
                    >
                      Retirer {overrun.suggestions.roundsToRemove} tour
                      {overrun.suggestions.roundsToRemove > 1 ? "s" : ""} ce jour-là (régénère la rotation)
                    </Button>
                  )}
                </div>
                {draft.days.length > 1 && (
                  <p className="text-xs text-muted">La durée d&apos;un tour s&apos;applique à tous les jours.</p>
                )}
              </div>
            )}
            <table className="w-full text-sm">
              <caption className="sr-only">Déroulé du jour {day.dayIndex}</caption>
              <thead>
                <tr className="bg-primary text-left text-on-primary">
                  <th
                    scope="col"
                    className="px-2 pt-2 pb-1 font-heading text-lg leading-none font-normal tracking-wide"
                  >
                    Horaire
                  </th>
                  <th
                    scope="col"
                    className="px-2 pt-2 pb-1 font-heading text-lg leading-none font-normal tracking-wide"
                  >
                    Étape
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.length === 0 && (
                  <tr>
                    <td colSpan={2} className="px-2 py-1.5 text-muted">
                      Rien de prévu ce jour-là.
                    </td>
                  </tr>
                )}
                {entries.map((e, k) => {
                  const brk = e.breakIndex !== undefined ? draft.breaks[e.breakIndex] : undefined;
                  const passages =
                    brk?.ruptureFormat === "passages"
                      ? draft.matches.filter((m) => m.phase === "rupture" && m.breakIndex === e.breakIndex)
                      : [];
                  const overrun = overruns.find((o) => o.breakIndex === e.breakIndex);
                  return (
                    <tr
                      key={k}
                      className={`border-b-2 border-primary/15 ${e.kind === "round" ? "" : "bg-secondary/25 font-semibold"}`}
                    >
                      <td className="px-2 py-1.5 align-top font-heading text-lg leading-tight whitespace-nowrap">
                        {hhmm(e.start)}
                        {e.start !== e.end ? ` – ${hhmm(e.end)}` : ""}
                      </td>
                      <td className="px-2 py-1.5 align-top">
                        {timelineEntryTitle(e.kind, e.label)}
                        {brk?.ruptureFormat && (
                          <span className="text-muted"> ({RUPTURE_FORMAT_LABELS[brk.ruptureFormat]})</span>
                        )}
                        {passages.map((m) => (
                          <ul key={m.groupId} className="mt-1 flex flex-col text-xs">
                            <li className="font-semibold">{groupLabel.get(m.groupId) ?? ""}</li>
                            {m.teams.map((t) => (
                              <li key={t.teamId}>
                                {t.plannedAt ? hhmm(t.plannedAt) : "—"} · {teamLabel(t.teamId)}
                              </li>
                            ))}
                          </ul>
                        ))}
                        {overrun && (
                          <p role="alert" className={`mt-1 ${NOTICE.inline} text-xs`}>
                            Les passages dépassent le bloc de {overrun.minutes} min : allongez le bloc ou changez de
                            format.
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}

      <section aria-labelledby="blocs-deroule" className="flex flex-col gap-2">
        <h3 id="blocs-deroule" className="font-heading text-2xl leading-none tracking-wide">
          Blocs du déroulé
        </h3>
        <BreaksEditor
          days={draft.days}
          breaks={draft.breaks}
          workshops={workshops}
          onChange={(breaks) => onChange({ ...draft, breaks })}
        />
      </section>
    </div>
  );
}

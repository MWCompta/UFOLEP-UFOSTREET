"use client";

import { useState } from "react";
import type { PeriodTemplate } from "@/domain/finals/templates";

export type PeriodsEditorProps = {
  /** Composition actuelle de la rencontre. */
  periods: PeriodTemplate[];
  /** Ateliers du tournoi (lieu affiché de la période). */
  workshops: { id: string; label: string }[];
  /** Envoi en cours : boutons désactivés. */
  pending: boolean;
  onSave: (periods: PeriodTemplate[]) => void;
  onCancel: () => void;
};

const field = "min-h-11 w-full min-w-0 rounded border border-muted bg-surface px-2 text-base";

/**
 * Composition d'une rencontre (spec § 5.3) avant sa première période : 1 à 6 périodes, chacune avec
 * libellé (activité), terrain facultatif, durée (1–30 min) et mode de score. Contrôle de forme ici,
 * la base fait foi.
 */
export function PeriodsEditor(props: PeriodsEditorProps) {
  const [rows, setRows] = useState(() => props.periods.map((p) => ({ ...p, minutesText: String(p.minutes) })));
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const save = () => {
    const periods: PeriodTemplate[] = [];
    for (const [i, r] of rows.entries()) {
      const minutes = Number(r.minutesText);
      const label = r.label.trim();
      if (!label || label.length > 60) return setError(`Période ${i + 1} : libellé de 1 à 60 caractères.`);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30)
        return setError(`Période ${i + 1} : durée entière de 1 à 30 minutes.`);
      periods.push({ label, minutes, mode: r.mode, workshopId: r.workshopId });
    }
    setError(null);
    props.onSave(periods);
  };

  return (
    <fieldset className="flex flex-col gap-2 rounded border border-muted p-2">
      <legend className="px-1 text-sm font-semibold">Composition de la rencontre</legend>
      <ol className="flex flex-col gap-2">
        {rows.map((r, i) => (
          <li key={i} className="grid grid-cols-2 gap-2 rounded border border-muted p-2 sm:grid-cols-4">
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm sm:col-span-1">
              Période {i + 1}
              <input
                className={field}
                value={r.label}
                maxLength={60}
                onChange={(e) => update(i, { label: e.target.value })}
              />
            </label>
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm sm:col-span-1">
              Terrain
              <select
                className={field}
                value={r.workshopId ?? ""}
                onChange={(e) => update(i, { workshopId: e.target.value || null })}
              >
                <option value="">Aucun</option>
                {props.workshops.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              Durée (min)
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                step={1}
                className={field}
                value={r.minutesText}
                onChange={(e) => update(i, { minutesText: e.target.value })}
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              Mode
              <select
                className={field}
                value={r.mode}
                onChange={(e) => update(i, { mode: e.target.value as PeriodTemplate["mode"] })}
              >
                <option value="score">Score</option>
                <option value="winner_point">Point au vainqueur</option>
              </select>
            </label>
            {rows.length > 1 && (
              <button
                type="button"
                className="col-span-2 min-h-11 justify-self-start text-sm text-primary underline sm:col-span-4"
                disabled={props.pending}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
              >
                Retirer la période {i + 1}
              </button>
            )}
          </li>
        ))}
      </ol>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {rows.length < 6 && (
          <button
            type="button"
            className="min-h-11 rounded border border-primary px-3 font-semibold text-primary disabled:opacity-50"
            disabled={props.pending}
            onClick={() =>
              setRows((rs) => [...rs, { label: "Foot à 5", minutes: 6, minutesText: "6", mode: "score", workshopId: null }])
            }
          >
            Ajouter une période
          </button>
        )}
        <button
          type="button"
          className="min-h-11 rounded border border-primary bg-primary px-3 font-semibold text-on-primary disabled:opacity-50"
          disabled={props.pending}
          onClick={save}
        >
          Enregistrer la composition
        </button>
        <button type="button" className="min-h-11 px-3 text-primary underline" onClick={props.onCancel}>
          Annuler
        </button>
      </div>
    </fieldset>
  );
}

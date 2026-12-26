"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { Select, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import type { FinalTemplates, PeriodTemplate } from "@/domain/finals/templates";

const MAX_PERIODS = 6;

type Key = "main" | "final";
type Row = PeriodTemplate & { key: number };

const SECTIONS: { key: Key; title: string; hint: string }[] = [
  {
    key: "main",
    title: "Demi-finales, quarts, tableau, classement et poule",
    hint: "Composition de chaque rencontre de ces tours.",
  },
  { key: "final", title: "Finale et petite finale", hint: "Composition de la finale et de la petite finale." },
];

/**
 * Composition des rencontres de la phase finale : 1 à 6 périodes par gabarit (libellé, minutes, mode de
 * score, atelier facultatif). Les champs sont nommés `tpl.<gabarit>.<n>.<champ>` (lus par `parseFinalTemplates`).
 */
export function FinalTemplatesFields({
  initial,
  workshops,
}: {
  initial: FinalTemplates;
  workshops: { id: string; label: string }[];
}) {
  const [next, setNext] = useState(100);
  const [rows, setRows] = useState<Record<Key, Row[]>>(() => ({
    main: initial.main.map((p, i) => ({ ...p, key: i })),
    final: initial.final.map((p, i) => ({ ...p, key: 50 + i })),
  }));
  const update = (k: Key, key: number, patch: Partial<PeriodTemplate>) =>
    setRows((r) => ({ ...r, [k]: r[k].map((p) => (p.key === key ? { ...p, ...patch } : p)) }));
  const add = (k: Key) => {
    setRows((r) => ({ ...r, [k]: [...r[k], { label: "", minutes: 5, mode: "score", workshopId: null, key: next }] }));
    setNext((n) => n + 1);
  };
  const remove = (k: Key, key: number) => setRows((r) => ({ ...r, [k]: r[k].filter((p) => p.key !== key) }));

  return (
    <section className="panel flex flex-col gap-4 p-5">
      <SectionTitle>Composition des rencontres</SectionTitle>
      <p className="text-sm text-muted">
        Chaque rencontre de la phase finale se joue en 1 à {MAX_PERIODS} périodes. Mode « Score » : le score saisi
        s&apos;ajoute au cumul ; « Point au vainqueur » : 1 point au vainqueur de la période. La composition est copiée
        dans chaque rencontre à la qualification.
      </p>
      {SECTIONS.map((s) => (
        <fieldset key={s.key} className="flex flex-col gap-2">
          <legend className="font-heading text-2xl leading-none tracking-wide">{s.title}</legend>
          <p className="text-xs text-muted">{s.hint}</p>
          <ol className="flex flex-col gap-3">
            {rows[s.key].map((p, i) => {
              const name = (f: string) => `tpl.${s.key}.${i}.${f}`;
              const id = `${s.key}-${p.key}`;
              return (
                <li
                  key={p.key}
                  className="flex flex-col gap-2 border-2 border-l-8 border-primary border-l-secondary bg-background p-3"
                >
                  <span className="font-heading text-xl leading-none tracking-wide">Période {i + 1}</span>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="flex flex-col gap-1.5 text-sm" htmlFor={`${id}-label`}>
                      <span className="font-heading text-lg leading-tight tracking-wide">Libellé</span>
                      <TextInput
                        id={`${id}-label`}
                        name={name("label")}
                        maxLength={60}
                        required
                        value={p.label}
                        onChange={(e) => update(s.key, p.key, { label: e.target.value })}
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm" htmlFor={`${id}-minutes`}>
                      <span className="font-heading text-lg leading-tight tracking-wide">Minutes (1 à 30)</span>
                      <TextInput
                        id={`${id}-minutes`}
                        type="number"
                        name={name("minutes")}
                        min={1}
                        max={30}
                        required
                        value={p.minutes}
                        onChange={(e) => update(s.key, p.key, { minutes: Number(e.target.value) })}
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm" htmlFor={`${id}-mode`}>
                      <span className="font-heading text-lg leading-tight tracking-wide">Mode de score</span>
                      <Select
                        id={`${id}-mode`}
                        name={name("mode")}
                        value={p.mode}
                        onChange={(e) => update(s.key, p.key, { mode: e.target.value as PeriodTemplate["mode"] })}
                      >
                        <option value="score">Score</option>
                        <option value="winner_point">Point au vainqueur</option>
                      </Select>
                    </label>
                    <label className="flex flex-col gap-1.5 text-sm" htmlFor={`${id}-workshop`}>
                      <span className="font-heading text-lg leading-tight tracking-wide">Atelier (facultatif)</span>
                      <Select
                        id={`${id}-workshop`}
                        name={name("workshopId")}
                        value={p.workshopId ?? ""}
                        onChange={(e) => update(s.key, p.key, { workshopId: e.target.value || null })}
                      >
                        <option value="">Aucun</option>
                        {workshops.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                      </Select>
                    </label>
                  </div>
                  {rows[s.key].length > 1 && (
                    <button
                      type="button"
                      onClick={() => remove(s.key, p.key)}
                      className={`${buttonClass("neutral")} self-start`}
                    >
                      Retirer la période {i + 1}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {rows[s.key].length < MAX_PERIODS && (
            <button type="button" onClick={() => add(s.key)} className={`${buttonClass("secondary")} self-start`}>
              Ajouter une période
            </button>
          )}
        </fieldset>
      ))}
    </section>
  );
}

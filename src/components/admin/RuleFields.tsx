"use client";

import { useState } from "react";
import { Field, Select, TextInput, checkClass } from "@/components/ui/Field";
import type { ScoringRule } from "@/domain/scoring/rules";

const TYPES: { value: ScoringRule["type"]; label: string }[] = [
  { value: "versus", label: "Affrontement (victoire / nul / défaite)" },
  { value: "cooperation", label: "Coopération (réussite / échec)" },
  { value: "winners", label: "Rupture (gagnant·e·s / autres)" },
  { value: "ranking", label: "Classement par place" },
  { value: "contract", label: "Contrat (rempli / non rempli)" },
];

function Num({ name, label, value }: { name: string; label: string; value: number | undefined }) {
  return (
    <Field label={label}>
      <TextInput name={name} type="number" min={0} max={100} step={1} required defaultValue={value} />
    </Field>
  );
}

/** Champs numériques du barème selon son type ; noms lus par `ruleFromFields`. */
export function RuleFields({ initial }: { initial: ScoringRule }) {
  const [type, setType] = useState<ScoringRule["type"]>(initial.type);
  const r = initial.type === type ? initial : undefined;
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 border-2 border-l-8 border-primary border-l-secondary bg-background p-4">
      <legend className="bg-primary px-2 pt-1 pb-0.5 font-heading text-xl leading-none tracking-wide text-secondary">
        Barème
      </legend>
      <Field label="Type de barème">
        <Select name="ruleType" value={type} onChange={(e) => setType(e.target.value as ScoringRule["type"])}>
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </Select>
      </Field>
      <div key={type} className="grid gap-3 sm:grid-cols-3">
        {type === "versus" && (
          <>
            <Num name="ruleWin" label="Victoire" value={r?.type === "versus" ? r.win : undefined} />
            <Num name="ruleDraw" label="Match nul" value={r?.type === "versus" ? r.draw : undefined} />
            <Num name="ruleLoss" label="Défaite" value={r?.type === "versus" ? r.loss : undefined} />
          </>
        )}
        {type === "cooperation" && (
          <>
            <Num name="ruleSuccess" label="Réussite" value={r?.type === "cooperation" ? r.success : undefined} />
            <Num name="ruleFailure" label="Échec" value={r?.type === "cooperation" ? r.failure : undefined} />
          </>
        )}
        {type === "winners" && (
          <>
            <Num name="ruleWinner" label="Gagnant·e·s" value={r?.type === "winners" ? r.winner : undefined} />
            <Num name="ruleOther" label="Autres" value={r?.type === "winners" ? r.other : undefined} />
          </>
        )}
        {type === "ranking" && (
          <>
            <Field label="Points par place" hint="Séparés par des virgules, décroissants (ex. 6, 4, 3).">
              <TextInput
                name="rulePlaces"
                required
                pattern="[0-9 ,;]+"
                defaultValue={r?.type === "ranking" ? r.places.join(", ") : ""}
              />
            </Field>
            <Num name="ruleOthers" label="Autres places" value={r?.type === "ranking" ? r.others : undefined} />
          </>
        )}
        {type === "contract" && (
          <>
            <Num name="ruleFulfilled" label="Contrat rempli" value={r?.type === "contract" ? r.fulfilled : undefined} />
            <Num name="ruleFailed" label="Contrat non rempli" value={r?.type === "contract" ? r.failed : undefined} />
          </>
        )}
      </div>
      {(type === "versus" || type === "winners") && (
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold">
          <input
            type="checkbox"
            className={checkClass}
            name="ruleTieCountsAsWin"
            defaultChecked={r && (r.type === "versus" || r.type === "winners") ? !!r.tieCountsAsWin : false}
          />
          L&apos;égalité compte comme une victoire
        </label>
      )}
    </fieldset>
  );
}

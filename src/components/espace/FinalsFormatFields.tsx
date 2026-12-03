"use client";

import { useState } from "react";
import { Field, Select, TextInput } from "@/components/ui/Field";
import { FINALS_FORMATS, FINALS_LABELS, finalsFieldState, type FinalsConfig, type FinalsFormat } from "@/domain/tournament/finals";

const DISABLED = "opacity-50 cursor-not-allowed";

/** Choix du format de phase finale + réglages ; les champs sans objet pour le format sont grisés et désactivés. */
export function FinalsFormatFields({ initial }: { initial: FinalsConfig }) {
  const [format, setFormat] = useState<FinalsFormat>(initial.format);
  const on = finalsFieldState(format);
  const yesNo = (name: "thirdPlace" | "placementMatches", label: string) => (
    <Field label={label}>
      <Select name={name} defaultValue={initial[name] ? "oui" : "non"} disabled={!on[name]} className={on[name] ? "" : DISABLED}>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </Select>
    </Field>
  );

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="font-heading text-xl">Y aura-t-il une phase finale ?</legend>
        {FINALS_FORMATS.map((fmt) => (
          <label key={fmt} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="finalsFormat"
              value={fmt}
              checked={format === fmt}
              onChange={() => setFormat(fmt)}
              required
            />
            {FINALS_LABELS[fmt]}
          </label>
        ))}
      </fieldset>

      <section className="flex flex-col gap-4">
        <h2 className="font-heading text-xl">Réglages de la phase finale</h2>
        <p className="text-sm text-muted">
          Les réglages grisés n&apos;ont pas d&apos;objet pour le format choisi.
          Les réglages sans objet sont réinitialisés à l&apos;enregistrement.
        </p>
        <Field
          label="Nombre de qualifiés"
          hint="Seulement pour « Poule finale » et « Personnalisé » (2 à 64)."
        >
          <TextInput
            type="number"
            name="qualifiers"
            min={2}
            max={64}
            defaultValue={initial.qualifiers ?? ""}
            disabled={!on.qualifiers}
            className={on.qualifiers ? "" : DISABLED}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Appariements">
            <Select name="seeding" defaultValue={initial.seeding} disabled={!on.seeding} className={on.seeding ? "" : DISABLED}>
              <option value="ranking">Selon le classement</option>
              <option value="draw">Tirage au sort</option>
            </Select>
          </Field>
          <Field label="En cas d'égalité en phase finale">
            <Select name="tieBreak" defaultValue={initial.tieBreak} disabled={!on.tieBreak} className={on.tieBreak ? "" : DISABLED}>
              <option value="sudden_death">Mort subite</option>
              <option value="extra_time">Prolongation</option>
              <option value="preliminary_rank">Classement de la phase préliminaire</option>
            </Select>
          </Field>
          {yesNo("thirdPlace", "Petite finale (3e place)")}
          {yesNo("placementMatches", "Matchs de classement (5e à 8e places)")}
        </div>
      </section>
    </>
  );
}

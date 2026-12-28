"use client";

import { useState } from "react";
import { Card } from "@/components/ui/Card";
import { checkClass, Field, Select, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import {
  FINALS_FORMATS,
  FINALS_LABELS,
  finalsFieldState,
  type FinalsConfig,
  type FinalsFormat,
} from "@/domain/tournament/finals";

const DISABLED = "opacity-50 cursor-not-allowed";

/** Choix du format de phase finale + réglages ; les champs sans objet pour le format sont grisés et désactivés. */
export function FinalsFormatFields({ initial }: { initial: FinalsConfig }) {
  const [format, setFormat] = useState<FinalsFormat>(initial.format);
  const on = finalsFieldState(format);
  const yesNo = (name: "thirdPlace" | "placementMatches", label: string) => (
    <Field label={label}>
      <Select
        name={name}
        defaultValue={initial[name] ? "oui" : "non"}
        disabled={!on[name]}
        className={on[name] ? "" : DISABLED}
      >
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </Select>
    </Field>
  );

  return (
    <Card className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-heading text-3xl leading-[0.95] sm:text-4xl">
          Y aura-t-il une phase finale ?
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {/* « Personnalisé » n'est pas proposé ; un tournoi déjà réglé ainsi voit sa valeur, grisée. */}
          {FINALS_FORMATS.filter((fmt) => fmt !== "custom" || initial.format === "custom").map((fmt) => (
            <label
              key={fmt}
              className="flex min-h-11 items-center gap-3 border-2 border-primary bg-background px-3 text-sm font-semibold has-checked:bg-secondary has-checked:text-on-secondary has-disabled:cursor-not-allowed has-disabled:opacity-50"
            >
              <input
                type="radio"
                className={checkClass}
                name="finalsFormat"
                value={fmt}
                checked={format === fmt}
                onChange={() => setFormat(fmt)}
                disabled={fmt === "custom"}
                required
              />
              {FINALS_LABELS[fmt]}
              {fmt === "custom" && " (bientôt disponible)"}
            </label>
          ))}
        </div>
        {/* Un bouton désactivé n'est pas envoyé avec le formulaire. */}
        {format === "custom" && <input type="hidden" name="finalsFormat" value="custom" />}
      </fieldset>

      <section className="flex flex-col gap-4 border-t-2 border-primary/15 pt-5">
        <SectionTitle>Réglages de la phase finale</SectionTitle>
        <p className="text-sm text-muted">
          Les réglages grisés n&apos;ont pas d&apos;objet pour le format choisi. Les réglages sans objet sont
          réinitialisés à l&apos;enregistrement.
        </p>
        <Field label="Nombre de qualifiés" hint="Seulement pour « Poule finale » (2 à 64).">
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
            <Select
              name="seeding"
              defaultValue={initial.seeding}
              disabled={!on.seeding}
              className={on.seeding ? "" : DISABLED}
            >
              <option value="ranking">Selon le classement</option>
              <option value="draw">Tirage au sort</option>
            </Select>
          </Field>
          <Field label="En cas d'égalité en phase finale">
            <Select
              name="tieBreak"
              defaultValue={initial.tieBreak}
              disabled={!on.tieBreak}
              className={on.tieBreak ? "" : DISABLED}
            >
              <option value="sudden_death">Mort subite</option>
              <option value="extra_time">Prolongation</option>
              <option value="preliminary_rank">Classement de la phase préliminaire</option>
            </Select>
          </Field>
          {yesNo("thirdPlace", "Petite finale (3e place)")}
          {yesNo("placementMatches", "Matchs de classement (5e à 8e places)")}
        </div>
      </section>
    </Card>
  );
}

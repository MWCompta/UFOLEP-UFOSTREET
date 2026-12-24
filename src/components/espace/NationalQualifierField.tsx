export const NATIONAL_QUALIFIER_QUESTION =
  "Ce tournoi désigne-t-il l'équipe (ou les équipes) envoyée(s) à la finale nationale ?";
export const NATIONAL_QUALIFIER_HINT = "Non pour un tournoi intermédiaire qui qualifie seulement pour une finale départementale.";

/**
 * Question « tournoi qualifiant » : Oui / Non (valeurs « oui » / « non » du schéma de formulaire).
 * `value` absent : aucune réponse pré-cochée (création). `disabled` : lecture seule (tournoi archivé).
 */
export function NationalQualifierField({ value, disabled = false }: { value?: boolean; disabled?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm" aria-describedby="national-qualifier-hint">
      <legend className="mb-1">{NATIONAL_QUALIFIER_QUESTION}</legend>
      <div className="flex flex-wrap gap-4">
        {(["oui", "non"] as const).map((v) => (
          <label key={v} className="flex items-center gap-2">
            <input
              type="radio"
              name="nationalQualifier"
              value={v}
              required
              disabled={disabled}
              defaultChecked={value === undefined ? undefined : value === (v === "oui")}
            />
            {v === "oui" ? "Oui" : "Non"}
          </label>
        ))}
      </div>
      <span id="national-qualifier-hint" className="text-xs text-muted">
        {NATIONAL_QUALIFIER_HINT}
      </span>
    </fieldset>
  );
}

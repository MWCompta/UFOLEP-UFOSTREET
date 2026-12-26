import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";

export const inputClass =
  "w-full min-h-11 border-2 border-primary bg-background px-3 py-2 text-base text-text focus:outline-2 focus:outline-primary focus:ring-4 focus:ring-secondary";

const labelClass = "font-heading text-lg leading-tight tracking-wide";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className={labelClass}>{label}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputClass} ${props.className ?? ""}`} />;
}

const CHOICE =
  "flex min-h-11 min-w-20 items-center justify-center border-2 border-primary bg-background px-5 pt-2 pb-1 font-heading text-xl leading-none tracking-wide text-text " +
  "cursor-pointer peer-checked:bg-primary peer-checked:text-secondary " +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-primary peer-focus-visible:ring-4 peer-focus-visible:ring-secondary " +
  "peer-disabled:cursor-not-allowed peer-disabled:opacity-50";

/** Choix « Oui / Non » en deux gros boutons radio ; les valeurs « oui » / « non » sont lues par les schémas de formulaire. */
export function YesNo({ name, label, value, hint }: { name: string; label: string; value: boolean; hint?: string }) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span id={labelId} className={labelClass}>
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={labelId} aria-describedby={hint ? hintId : undefined} className="flex gap-2.5">
        {(["oui", "non"] as const).map((v) => (
          <label key={v} className="relative">
            <input type="radio" name={name} value={v} defaultChecked={value === (v === "oui")} className="peer sr-only" />
            <span className={CHOICE}>{v === "oui" ? "Oui" : "Non"}</span>
          </label>
        ))}
      </div>
      {hint && (
        <span id={hintId} className="text-xs text-muted">
          {hint}
        </span>
      )}
    </div>
  );
}

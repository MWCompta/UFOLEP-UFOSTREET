import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";

export const inputClass =
  "w-full rounded border border-muted bg-surface px-3 py-2 text-text focus:outline-2 focus:outline-primary";

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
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

/** Liste « Oui / Non » dont les valeurs « oui » / « non » sont lues par les schémas de formulaire. */
export function YesNo({ name, label, value, hint }: { name: string; label: string; value: boolean; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      <Select name={name} defaultValue={value ? "oui" : "non"}>
        <option value="oui">Oui</option>
        <option value="non">Non</option>
      </Select>
    </Field>
  );
}

import type { ButtonHTMLAttributes } from "react";

const VARIANTS = {
  primary: "bg-primary text-on-primary",
  secondary: "border border-primary text-primary",
  danger: "border border-text bg-surface text-text underline",
} as const;

type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS };

export function Button({ variant = "primary", className = "", type = "submit", ...rest }: Props) {
  return (
    <button
      type={type}
      className={`rounded px-3 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...rest}
    />
  );
}

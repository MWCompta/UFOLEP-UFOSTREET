import type { ReactNode } from "react";

const TONES = {
  yellow: "border-t-secondary bg-background text-text",
  red: "border-t-accent bg-background text-text",
  dark: "border-t-secondary bg-wall text-on-primary",
} as const;

/** Chiffre clé : grand chiffre Bebas, cadre noir, bande de couleur en haut ; `dark` pour le chiffre phare. */
export function StatTile({ value, label, tone = "yellow" }: { value: ReactNode; label: string; tone?: keyof typeof TONES }) {
  return (
    <div className={`flex flex-col gap-1 border-2 border-t-8 border-primary px-3 pt-2.5 pb-3 ${TONES[tone]}`}>
      <span className={`font-heading text-5xl leading-none ${tone === "dark" ? "text-secondary" : ""}`}>{value}</span>
      <span className="text-xs font-semibold tracking-wide uppercase">{label}</span>
    </div>
  );
}

import type { ReactNode } from "react";

/** Carte blanche à bord noir et ombre décalée ; `dark` : carte noire texturée à ombre jaune. */
export function Card({ children, className = "", dark = false }: { children: ReactNode; className?: string; dark?: boolean }) {
  const look = dark ? "bg-wall border-2 border-primary text-on-primary shadow-[6px_6px_0_var(--color-secondary)]" : "panel";
  return <div className={`${look} p-5 ${className}`}>{children}</div>;
}

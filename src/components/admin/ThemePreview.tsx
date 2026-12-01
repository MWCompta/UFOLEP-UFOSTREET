import type { CSSProperties } from "react";
import { themeToCssVars } from "@/domain/theme/css-vars";
import type { ThemeTokens } from "@/domain/theme/tokens";

/** Aperçu isolé : les variables de thème sont posées sur ce conteneur, pas sur la page. */
export function ThemePreview({ theme, logoUrl }: { theme: ThemeTokens; logoUrl: string | null }) {
  const style = themeToCssVars(theme) as CSSProperties;
  return (
    <div
      style={style}
      aria-label="Aperçu du thème"
      className="overflow-hidden rounded border border-muted bg-background font-body text-text"
    >
      <header className="flex items-center gap-3 bg-primary px-4 py-3 text-on-primary">
        {logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="h-8 w-auto" />
        )}
        <span className="font-heading text-xl">Nom du dispositif</span>
      </header>
      <div className="flex flex-col gap-3 p-4">
        <p>Texte courant du dispositif. <span className="text-muted">Texte secondaire.</span></p>
        <button type="button" className="self-start rounded bg-primary px-4 py-2 font-semibold text-on-primary">
          Bouton d&apos;exemple
        </button>
        <div className="rounded bg-surface p-3">
          <p className="font-heading text-lg">Classement</p>
          <ol className="mt-2 flex flex-col gap-1 text-sm">
            {[
              ["1", "Équipe Alpha", "24"],
              ["2", "Équipe Bravo", "20"],
              ["3", "Équipe Charlie", "17"],
            ].map(([rank, name, pts]) => (
              <li key={rank} className="flex justify-between border-b border-muted py-1">
                <span>
                  {rank}. {name}
                </span>
                <span className="font-semibold">{pts} pts</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="rounded bg-secondary px-3 py-2 text-sm text-on-secondary">Bandeau secondaire</p>
      </div>
    </div>
  );
}

import type { CSSProperties, ReactNode } from "react";
import { themeToCssVars } from "@/domain/theme/css-vars";
import type { ThemeTokens } from "@/domain/theme/tokens";

function googleFontsHref(theme: ThemeTokens): string {
  const families = [...new Set([theme.fonts.heading, theme.fonts.body])]
    .map((f) => `family=${encodeURIComponent(f).replace(/%20/g, "+")}:wght@400;600;700`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

/** Pose le thème du dispositif (variables CSS + polices) sur un conteneur. */
export function ProgramTheme({ theme, children }: { theme: ThemeTokens; children: ReactNode }) {
  // Les propriétés personnalisées sont valides en CSS mais absentes du type CSSProperties.
  const style = themeToCssVars(theme) as CSSProperties;
  return (
    <div
      style={style}
      className="flex min-h-full flex-1 flex-col bg-background font-body text-text"
    >
      <link rel="stylesheet" href={googleFontsHref(theme)} precedence="default" />
      {children}
    </div>
  );
}

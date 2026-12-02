import type { CSSProperties, ReactNode } from "react";
import { themeToCssVars } from "@/domain/theme/css-vars";
import { resolveTheme } from "@/domain/theme/tokens";

/**
 * Corps de page portant le thème du dispositif (variables CSS) : le fond de page suit le thème.
 * Le thème est revalidé ici ; une valeur invalide retombe sur le thème provisoire.
 */
export function ProgramTheme({ theme, children }: { theme: unknown; children: ReactNode }) {
  // Les propriétés personnalisées sont valides en CSS mais absentes du type CSSProperties.
  const style = themeToCssVars(resolveTheme(theme)) as CSSProperties;
  return (
    <body style={style} className="flex min-h-full flex-col bg-background font-body text-text">
      {children}
    </body>
  );
}

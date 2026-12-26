import type { ReactNode } from "react";
import type { StructureLogo } from "@/lib/brand/tournament-brand";
import { loadSiteTheme } from "@/lib/theme/program-theme";
import { LogoBand } from "./LogoBand";
import { SiteFooter } from "./SiteFooter";
import { SiteHeader } from "./SiteHeader";

/**
 * Habillage commun d'une page : bandeau des logos, en-tête, contenu, bas de page.
 * Le contact du bas de page vient du thème (lecture mémorisée, partagée avec la mise en page racine).
 */
export async function SiteChrome({
  structure = null,
  signedIn,
  children,
}: {
  structure?: StructureLogo | null;
  signedIn: boolean;
  children: ReactNode;
}) {
  const theme = await loadSiteTheme();
  return (
    <>
      <LogoBand structure={structure} />
      <SiteHeader signedIn={signedIn} />
      <div className="flex flex-1 flex-col">{children}</div>
      <SiteFooter contact={theme.contact ?? null} signedIn={signedIn} />
    </>
  );
}

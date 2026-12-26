"use client";

import dynamic from "next/dynamic";
import type { PlanningWorkspaceProps } from "./PlanningWorkspace";

/**
 * L'onglet Planning n'est rendu que dans le navigateur (ssr: false) : son
 * rendu serveur coûterait du temps de calcul (limite Cloudflare) sans rien
 * apporter, l'éditeur étant entièrement interactif. Son code est chargé à
 * part du paquet de la page.
 */
const PlanningWorkspace = dynamic(() => import("./PlanningWorkspace").then((m) => m.PlanningWorkspace), {
  ssr: false,
  loading: () => (
    <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
      Chargement de l&apos;éditeur de planning…
    </p>
  ),
});

export function PlanningWorkspaceLoader(props: PlanningWorkspaceProps) {
  return <PlanningWorkspace {...props} />;
}

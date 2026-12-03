"use client";

import { useState, useTransition, type SyntheticEvent } from "react";
import { revealStaffLink, type RevealedLink } from "./actions";
import { StaffLinkView } from "./StaffLinkView";

/**
 * Réaffichage du lien d'un accès actif, à la demande : le lien est déchiffré côté serveur à
 * l'ouverture du bloc, gardé en mémoire seulement le temps de l'affichage, oublié à la fermeture.
 */
export function StaffLinkReveal({ tournamentId, tokenId, label }: { tournamentId: string; tokenId: string; label: string }) {
  const [result, setResult] = useState<RevealedLink | null>(null);
  const [pending, startTransition] = useTransition();

  function onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (!event.currentTarget.open) {
      setResult(null);
      return;
    }
    startTransition(async () => {
      try {
        setResult(await revealStaffLink(tournamentId, tokenId));
      } catch {
        setResult({ error: "Réaffichage impossible pour le moment. Réessayez." });
      }
    });
  }

  return (
    <details onToggle={onToggle} className="rounded border border-muted p-2">
      <summary className="cursor-pointer text-sm font-semibold text-primary">
        Afficher le lien et le QR<span className="sr-only"> de « {label} »</span>
      </summary>
      <section aria-label={`Lien de « ${label} »`} className="mt-2 flex flex-col gap-2">
        {pending ? (
          <p role="status" className="text-sm">
            Chargement…
          </p>
        ) : result && "error" in result ? (
          <p role="alert" className="text-sm">
            {result.error}
          </p>
        ) : result ? (
          <StaffLinkView link={result.link} svg={result.svg} />
        ) : null}
      </section>
    </details>
  );
}

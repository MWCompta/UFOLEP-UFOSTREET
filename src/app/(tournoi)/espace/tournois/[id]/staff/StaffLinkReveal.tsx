"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type SyntheticEvent } from "react";
import { revealStaffLink, type RevealedLink } from "./actions";
import { StaffLinkView } from "./StaffLinkView";
import { NOTICE } from "@/components/ui/Notice";

/**
 * Réaffichage du lien d'un accès actif, à la demande : le lien est déchiffré côté serveur à
 * l'ouverture du bloc, gardé en mémoire seulement le temps de l'affichage, oublié à la fermeture.
 */
export function StaffLinkReveal({ tournamentId, tokenId, label }: { tournamentId: string; tokenId: string; label: string }) {
  const [result, setResult] = useState<RevealedLink | null>(null);
  const [pending, startTransition] = useTransition();
  // Numéro de la demande en cours : une réponse tardive (bloc refermé ou rouvert) est ignorée.
  const requestId = useRef(0);

  function onToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const current = ++requestId.current;
    if (!event.currentTarget.open) {
      setResult(null);
      return;
    }
    startTransition(async () => {
      let next: RevealedLink;
      try {
        next = await revealStaffLink(tournamentId, tokenId);
      } catch (e) {
        unstable_rethrow(e);
        next = { error: "Réaffichage impossible pour le moment. Réessayez." };
      }
      if (current === requestId.current) setResult(next);
    });
  }

  return (
    <details onToggle={onToggle} className="w-full border-2 border-dashed border-primary p-2">
      <summary className="flex min-h-11 cursor-pointer items-center font-heading text-lg leading-none tracking-wide">
        Afficher le lien et le QR<span className="sr-only"> de « {label} »</span>
      </summary>
      <section aria-label={`Lien de « ${label} »`} className="mt-2 flex flex-col gap-2">
        {pending ? (
          <p role="status" className="text-sm">
            Chargement…
          </p>
        ) : result && "error" in result ? (
          <p role="alert" className={`${NOTICE.inline} text-sm`}>
            {result.error}
          </p>
        ) : result ? (
          <StaffLinkView link={result.link} svg={result.svg} />
        ) : null}
      </section>
    </details>
  );
}

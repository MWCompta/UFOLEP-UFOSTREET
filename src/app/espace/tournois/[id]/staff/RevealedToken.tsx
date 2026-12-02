"use client";

import { useEffect, useState } from "react";
import { clearRevealedToken } from "./actions";

/**
 * Affiche le lien d'accès et son QR une seule fois. Les valeurs sont gardées en état local :
 * le cookie d'affichage est supprimé dès l'arrivée, le rafraîchissement qui suit ne les efface pas,
 * mais un rechargement de la page les fait disparaître.
 */
export function RevealedToken({
  tournamentId,
  link,
  svg,
}: {
  tournamentId: string;
  link: string | null;
  svg: string | null;
}) {
  const [shown, setShown] = useState<{ link: string; svg: string } | null>(
    link && svg ? { link, svg } : null,
  );
  const [copied, setCopied] = useState(false);

  // Le composant reste monté : après suppression du cookie, la page est rendue sans jeton
  // mais l'affichage garde la valeur reçue (jusqu'au prochain rechargement).
  if (link && svg && shown?.link !== link) setShown({ link, svg });

  useEffect(() => {
    if (link) void clearRevealedToken(tournamentId);
  }, [link, tournamentId]);

  if (!shown) return null;

  async function copy() {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section aria-label="Nouvel accès" className="flex flex-col gap-2 rounded border border-primary bg-surface p-3">
      <h3 className="font-semibold">Accès créé : à transmettre maintenant</h3>
      <p className="text-sm">
        Ce lien ne sera plus jamais affiché : copiez-le ou faites scanner le QR code avant de quitter cette page.
      </p>
      <p data-testid="staff-link" className="break-all font-mono text-sm">{shown.link}</p>
      <button
        type="button"
        onClick={copy}
        className="w-fit rounded border border-primary px-3 py-2 text-sm font-semibold text-primary"
      >
        Copier le lien
      </button>
      <p role="status" className="text-sm">
        {copied ? "Lien copié." : ""}
      </p>
      <div
        role="img"
        aria-label="QR code du lien d'accès staff"
        className="w-48 rounded border border-muted bg-white p-1 [&>svg]:h-auto [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: shown.svg }}
      />
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { clearRevealedToken } from "./actions";
import { StaffLinkView } from "./StaffLinkView";

/**
 * Affiche le lien d'accès et son QR juste après la création. Les valeurs sont gardées en état local :
 * le cookie d'affichage est supprimé dès l'arrivée, le rafraîchissement qui suit ne les efface pas,
 * mais un rechargement de la page les fait disparaître.
 */
export function RevealedToken({
  tournamentId,
  link,
  svg,
  redisplayable,
}: {
  tournamentId: string;
  link: string | null;
  svg: string | null;
  /** Lien conservé chiffré : il pourra être réaffiché depuis la liste des accès. */
  redisplayable: boolean;
}) {
  const [shown, setShown] = useState<{ link: string; svg: string; redisplayable: boolean } | null>(
    link && svg ? { link, svg, redisplayable } : null,
  );

  // Le composant reste monté : après suppression du cookie, la page est rendue sans jeton
  // mais l'affichage garde la valeur reçue (jusqu'au prochain rechargement).
  if (link && svg && shown?.link !== link) setShown({ link, svg, redisplayable });

  useEffect(() => {
    if (link) void clearRevealedToken(tournamentId);
  }, [link, tournamentId]);

  if (!shown) return null;

  return (
    <section
      aria-label="Nouvel accès"
      className="flex flex-col items-start gap-3 border-2 border-primary bg-background p-5 shadow-[6px_6px_0_var(--color-secondary)]"
    >
      <h3 className="font-heading text-3xl leading-none">Accès créé : à transmettre maintenant</h3>
      <p className="text-sm">
        {shown.redisplayable
          ? "Copiez le lien ou faites scanner le QR code. Tant que l'accès est actif, vous pourrez le réafficher depuis la liste des accès."
          : "Ce lien ne pourra pas être réaffiché (clé de chiffrement absente) : copiez-le ou faites scanner le QR code avant de quitter cette page."}
      </p>
      <StaffLinkView link={shown.link} svg={shown.svg} />
    </section>
  );
}

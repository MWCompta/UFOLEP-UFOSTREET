"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import type { ArchiveInfo } from "@/lib/tournaments/archive";
import { NOTICE } from "@/components/ui/Notice";

/**
 * « Archiver le tournoi » (module 6c, spec § 6.2) : tournoi terminé, chargé ou architecte ; panneau de
 * confirmation (définitif), rappel si une qualification nationale reste à confirmer. Sous le bouton :
 * date de l'archivage automatique ou sa suspension.
 */
export function ArchiveTournament({
  tournamentId,
  info,
  archiveTournament,
}: {
  tournamentId: string;
  /** Échéance ou suspension (qualification nationale à confirmer, rappelée à la confirmation) ; null : rien. */
  info: ArchiveInfo | null;
  archiveTournament: (tournamentId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const trigger = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const suspended = info?.kind === "suspended";

  // Panneau ouvert : focus sur son premier bouton ; refermé : retour au bouton d'ouverture.
  useEffect(() => {
    if (open) panel.current?.querySelector("button")?.focus();
    else if (wasOpen.current) trigger.current?.querySelector("button")?.focus();
    wasOpen.current = open;
  }, [open]);

  const archive = () =>
    startTransition(async () => {
      setMessage(null);
      const r = await archiveTournament(tournamentId);
      if (!r.ok) setMessage(r.message);
    });

  return (
    <section aria-labelledby="archivage-titre" className="panel flex min-w-0 flex-col gap-3 p-5">
      <SectionTitle id="archivage-titre">Archivage</SectionTitle>
      {open ? (
        <div
          ref={panel}
          role="group"
          aria-labelledby="archiver-titre"
          className="flex min-w-0 flex-col gap-3 border-2 border-l-8 border-primary border-l-accent bg-background p-4"
        >
          <h3 id="archiver-titre" className="font-heading text-2xl leading-none">
            Archiver le tournoi ?
          </h3>
          <p className="text-sm">
            Le tournoi passera en lecture seule pour tout le monde. Cette action est définitive.
            {suspended && <> Aucune qualification nationale ne pourra plus être confirmée.</>}
          </p>
          {message && (
            <p role="alert" className={`${NOTICE.inline} text-sm`}>
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={pending} onClick={archive}>
              Archiver le tournoi
            </Button>
            <Button
              type="button"
              variant="neutral"
              disabled={pending}
              onClick={() => {
                setMessage(null);
                setOpen(false);
              }}
            >
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        <div ref={trigger} className="self-start">
          <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
            Archiver le tournoi
          </Button>
        </div>
      )}
      {info && (
        <p className="text-sm text-muted">
          {info.kind === "due" ? info.label : "Archivage automatique suspendu : qualification nationale à confirmer"}
        </p>
      )}
    </section>
  );
}

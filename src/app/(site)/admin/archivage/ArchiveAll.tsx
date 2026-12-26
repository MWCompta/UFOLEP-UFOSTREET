"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import type { ActionFailure } from "@/lib/results/save";

/** « Archiver tous ces tournois » : confirmation avec le nombre ; seuls les tournois listés sont envoyés. */
export function ArchiveAll({
  ids,
  archiveTournaments,
}: {
  ids: string[];
  archiveTournaments: (ids: string[]) => Promise<{ ok: true; count: number } | ActionFailure>;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  const trigger = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) panel.current?.querySelector("button")?.focus();
    else if (wasOpen.current) trigger.current?.querySelector("button")?.focus();
    wasOpen.current = open;
  }, [open]);

  const n = ids.length;
  const archive = () =>
    startTransition(async () => {
      setMessage(null);
      const r = await archiveTournaments(ids);
      if (!r.ok) {
        setMessage({ text: r.message, error: true });
        return;
      }
      setOpen(false);
      setMessage({ text: r.count === 1 ? "1 tournoi archivé." : `${r.count} tournois archivés.`, error: false });
    });

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {open ? (
        <div
          ref={panel}
          role="group"
          aria-labelledby="archiver-tous-titre"
          className="flex min-w-0 flex-col gap-3 border-2 border-l-8 border-primary border-l-accent bg-background p-4"
        >
          <h2 id="archiver-tous-titre" className="font-heading text-2xl leading-none">
            {n === 1 ? "Archiver ce tournoi ?" : `Archiver ces ${n} tournois ?`}
          </h2>
          <p className="text-sm">
            {n === 1 ? "Le tournoi passera" : `Les ${n} tournois passeront`} en lecture seule pour tout le monde. Cette
            action est définitive. Aucune qualification nationale ne pourra plus être confirmée.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="danger" disabled={pending} onClick={archive}>
              {n === 1 ? "Archiver 1 tournoi" : `Archiver ${n} tournois`}
            </Button>
            <Button type="button" variant="neutral" disabled={pending} onClick={() => setOpen(false)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : (
        n > 0 && (
          <div ref={trigger} className="self-start">
            <Button
              type="button"
              onClick={() => {
                setMessage(null);
                setOpen(true);
              }}
            >
              Archiver tous ces tournois
            </Button>
          </div>
        )
      )}
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? NOTICE.alert : NOTICE.ok}>
          {message.text}
        </p>
      )}
    </div>
  );
}

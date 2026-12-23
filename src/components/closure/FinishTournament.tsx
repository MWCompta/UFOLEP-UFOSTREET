"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";

/**
 * « Terminer le tournoi / voir les résultats » : avant de terminer, panneau de confirmation qui liste
 * ce qui n'est pas joué (`finishWarnings`). Rien n'est bloqué.
 */
export function FinishTournament({
  tournamentId,
  warnings,
  finishTournament,
}: {
  tournamentId: string;
  warnings: string[];
  /** Redirige vers les résultats ; ne rend une réponse qu'en cas de refus. */
  finishTournament: (tournamentId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const trigger = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // Panneau ouvert : focus sur son premier bouton ; refermé : retour au bouton d'ouverture.
  useEffect(() => {
    if (open) panel.current?.querySelector("button")?.focus();
    else if (wasOpen.current) trigger.current?.querySelector("button")?.focus();
    wasOpen.current = open;
  }, [open]);

  const finish = () =>
    startTransition(async () => {
      setMessage(null);
      const r = await finishTournament(tournamentId);
      if (r && !r.ok) setMessage(r.message);
    });

  if (!open) {
    return (
      <div ref={trigger}>
        <Button type="button" onClick={() => setOpen(true)}>
          Terminer le tournoi / voir les résultats
        </Button>
      </div>
    );
  }

  return (
    <div
      ref={panel}
      role="group"
      aria-labelledby="terminer-titre"
      className="flex min-w-0 flex-col gap-3 rounded border border-primary bg-surface p-3"
    >
      <h3 id="terminer-titre" className="font-semibold">
        Terminer le tournoi ?
      </h3>
      {warnings.length === 0 ? (
        <p className="text-sm">Tout est joué.</p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm break-words">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending} onClick={finish}>
          Terminer le tournoi
        </Button>
        <Button
          type="button"
          variant="secondary"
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
  );
}

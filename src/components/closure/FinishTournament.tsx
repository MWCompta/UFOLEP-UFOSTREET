"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { closureWarnings, fetchClosure } from "@/lib/closure/fetch";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { NOTICE } from "@/components/ui/Notice";

/**
 * « Terminer le tournoi / voir les résultats » : avant de terminer, panneau de confirmation qui liste
 * ce qui n'est pas joué. Calculé dans le navigateur, à la demande (limite CPU des Workers). Rien n'est
 * bloqué.
 */
export function FinishTournament({
  tournamentId,
  slug,
  finishTournament,
}: {
  tournamentId: string;
  slug: string;
  /** Redirige vers les résultats ; ne rend une réponse qu'en cas de refus. */
  finishTournament: (tournamentId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [open, setOpen] = useState(false);
  /** null : en cours de calcul. */
  const [warnings, setWarnings] = useState<string[] | null>(null);
  /** Demande d'avertissements en cours : une réponse plus ancienne est ignorée. */
  const request = useRef(0);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const trigger = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  // Panneau ouvert : focus sur lui pendant le calcul, puis sur son premier bouton ; refermé : retour au
  // bouton d'ouverture.
  const loaded = warnings !== null;
  useEffect(() => {
    if (open && loaded) panel.current?.querySelector("button")?.focus();
    else if (open) panel.current?.focus();
    else if (wasOpen.current) trigger.current?.querySelector("button")?.focus();
    wasOpen.current = open;
  }, [open, loaded]);

  const show = async () => {
    const current = ++request.current;
    setMessage(null);
    setWarnings(null);
    setOpen(true);
    let next: string[];
    try {
      next = closureWarnings(await fetchClosure(createBrowserSupabase(), slug));
    } catch (error) {
      console.error("fetchClosure", error);
      next = closureWarnings({ ok: false, reason: "read_error" });
    }
    if (request.current === current) setWarnings(next);
  };

  const finish = () =>
    startTransition(async () => {
      setMessage(null);
      const r = await finishTournament(tournamentId);
      if (r && !r.ok) setMessage(r.message);
    });

  if (!open) {
    return (
      <div ref={trigger}>
        <Button type="button" onClick={show}>
          Terminer le tournoi / voir les résultats
        </Button>
      </div>
    );
  }

  return (
    <div
      ref={panel}
      role="group"
      tabIndex={-1}
      aria-labelledby="terminer-titre"
      className="flex min-w-0 flex-col gap-3 border-2 border-l-8 border-primary border-l-accent bg-background p-4"
    >
      <h3 id="terminer-titre" className="font-heading text-2xl leading-none">
        Terminer le tournoi ?
      </h3>
      {warnings === null ? (
        <p role="status" className="text-sm">
          Chargement…
        </p>
      ) : warnings.length === 0 ? (
        <p className="text-sm">Tout est joué.</p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm break-words">
          {warnings.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      )}
      {message && (
        <p role="alert" className={`${NOTICE.inline} text-sm`}>
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={pending || !loaded} onClick={finish}>
          Terminer le tournoi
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
  );
}

"use client";

import { useState } from "react";
import { setWorkshopClosed } from "@/app/(tournoi)/staff/table/live-actions";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";

export type WorkshopClosureProps = {
  tournamentId: string;
  workshops: { id: string; label: string }[];
  /** Ateliers fermés (lus dans `public_live`). */
  closedIds: string[];
  onDone: () => void;
};

/**
 * Fermeture et réouverture d'un atelier (spec § 5.3), confirmation en deux temps :
 * motif interne exigé (jamais public) et rappel que ses résultats ne comptent plus ;
 * la réouverture les fait recompter.
 */
export function WorkshopClosure({ tournamentId, workshops, closedIds, onDone }: WorkshopClosureProps) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const [pending, startTransition] = useActionTransition();
  const closed = new Set(closedIds);
  const sorted = [...workshops].sort((a, b) => a.label.localeCompare(b.label, "fr"));

  const submit = (w: { id: string; label: string }, close: boolean) =>
    startTransition(async () => {
      const r = await callAction(
        () =>
          setWorkshopClosed({
            tournamentId,
            workshopId: w.id,
            closed: close,
            ...(close && { reason }),
          }),
        { message: NETWORK_ACTION_MESSAGE },
      );
      if (!r.ok) {
        setMessage({ alert: true, text: r.message });
        return;
      }
      setConfirming(null);
      setReason("");
      setMessage({
        alert: false,
        text: close
          ? `${w.label} fermé : ses résultats ne comptent plus au classement.`
          : `${w.label} rouvert : ses résultats comptent de nouveau.`,
      });
      onDone();
    });

  const base = "min-h-11 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
  const button = `${base} bg-background text-text`;

  return (
    // Ouvert tant qu'un atelier est fermé, ou qu'un message est affiché (la dernière
    // réouverture ne replie pas le bloc sur son message « rouvert »).
    <details className="border-2 border-primary/40 px-2" open={closed.size > 0 || message !== null || undefined}>
      <summary className="cursor-pointer py-2 font-semibold">
        Ateliers{closed.size > 0 ? ` · ${closed.size} fermé${closed.size > 1 ? "s" : ""}` : ""}
      </summary>
      {message && (
        <p role={message.alert ? "alert" : "status"} className="mb-2 border-2 border-primary p-2 text-sm">
          {message.text}
        </p>
      )}
      <ul className="mb-2 flex flex-col gap-1">
        {sorted.map((w) => {
          const isClosed = closed.has(w.id);
          return (
            <li key={w.id} className="flex flex-col gap-2 border-2 border-primary/40 px-2 py-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`min-w-32 flex-1 font-semibold ${isClosed ? "line-through" : ""}`}>{w.label}</span>
                {isClosed && <span className="text-sm font-semibold">Atelier fermé</span>}
                {confirming !== w.id && (
                  <button
                    type="button"
                    className={button}
                    disabled={pending}
                    onClick={() => {
                      setConfirming(w.id);
                      setReason("");
                      setMessage(null);
                    }}
                  >
                    {isClosed ? "Rouvrir…" : "Fermer…"}
                  </button>
                )}
              </div>
              {confirming === w.id && (
                <form
                  className="flex flex-col gap-2 pb-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submit(w, !isClosed);
                  }}
                >
                  {isClosed ? (
                    <p className="text-sm">
                      Rouvrir {w.label} ? Ses résultats déjà saisis comptent de nouveau au classement et ses rencontres
                      se saisissent à nouveau.
                    </p>
                  ) : (
                    <>
                      <p role="note" className="text-sm font-semibold">
                        Fermer {w.label} ? Ses résultats ne comptent plus au classement (rencontres jouées comme à
                        venir) et ses rencontres ne se saisissent plus.
                      </p>
                      <label className="flex flex-col gap-1 text-sm">
                        Motif (interne, jamais affiché au public)
                        <textarea
                          required
                          maxLength={500}
                          rows={2}
                          className="border-2 border-primary/40 bg-paper p-2 text-base"
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className={`${base} bg-primary text-on-primary`}
                      disabled={pending || (!isClosed && reason.trim() === "")}
                    >
                      {isClosed ? "Confirmer la réouverture" : "Confirmer la fermeture"}
                    </button>
                    <button type="button" className={button} disabled={pending} onClick={() => setConfirming(null)}>
                      Annuler
                    </button>
                  </div>
                </form>
              )}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

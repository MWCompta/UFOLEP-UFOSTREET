"use client";

import { unstable_rethrow } from "next/navigation";
import { useRef, useState, useTransition, type FormEvent } from "react";
import { deleteTournament } from "@/app/(tournoi)/espace/tournois/[id]/actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, TextInput } from "@/components/ui/Field";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { canDelete, type TournamentStatus } from "@/domain/tournament/status";
import { NOTICE } from "@/components/ui/Notice";

const DELETE_FAILED = "La suppression a échoué : vérifiez votre connexion et réessayez.";

/** « 2 équipes et 7 joueur·ses inscrits seront supprimés. » ; comptage illisible : sans chiffres. */
function lossSentence(teams: number | null, players: number | null): string {
  if (teams === null || players === null) return "Les équipes et joueur·ses inscrits seront supprimés.";
  return `${teams} ${teams > 1 ? "équipes" : "équipe"} et ${players} ${players > 1 ? "joueur·ses" : "joueur·se"} inscrits seront supprimés.`;
}

/**
 * Zone sensible de l'onglet Infos : suppression d'un tournoi qui n'a pas commencé, confirmée en
 * retapant son nom. Redirige vers Mon espace ; la base refuse un tournoi commencé entre-temps.
 */
export function DeleteTournament({
  tournamentId,
  name,
  status,
  teamCount,
  playerCount,
}: {
  tournamentId: string;
  name: string;
  status: TournamentStatus;
  teamCount: number | null;
  playerCount: number | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  if (!canDelete(status)) return null;
  const matches = typed.trim() === name;

  const open = () => {
    setTyped("");
    setMessage(null);
    dialog.current?.showModal();
    field.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!matches || pending) return;
    setMessage(null);
    startTransition(async () => {
      try {
        const r = await deleteTournament(tournamentId, typed);
        if (r && !r.ok) setMessage(r.message);
      } catch (e) {
        // La redirection vers Mon espace (réussite) ou /connexion est menée par Next.
        unstable_rethrow(e);
        setMessage(DELETE_FAILED);
      }
    });
  };

  return (
    <Card className="flex flex-col items-start gap-3">
      <SectionTitle>Zone sensible</SectionTitle>
      <p className="text-sm">
        Un tournoi qui n&apos;a pas commencé peut être supprimé, par exemple s&apos;il a été créé par erreur. Cette
        action est définitive.
      </p>
      <Button type="button" variant="danger" onClick={open}>
        Supprimer le tournoi
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby="supprimer-titre"
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
        className="panel m-auto w-[calc(100%-1.5rem)] max-w-md p-0 text-current backdrop:bg-black/50"
      >
        <form onSubmit={submit} className="flex max-h-[90vh] flex-col gap-3 overflow-y-auto p-5">
          <h3 id="supprimer-titre" className="font-heading text-2xl leading-none break-words">
            Supprimer « {name} » ?
          </h3>
          <p className="text-sm">
            {lossSentence(teamCount, playerCount)} Les équipes ne sont pas prévenues automatiquement.
          </p>
          <Field label="Retapez le nom du tournoi">
            <TextInput ref={field} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
          </Field>
          {message && (
            <p role="alert" className={`${NOTICE.inline} text-sm`}>
              {message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" disabled={!matches || pending}>
              Supprimer définitivement
            </Button>
            <Button type="button" variant="neutral" disabled={pending} onClick={() => dialog.current?.close()}>
              Annuler
            </Button>
          </div>
        </form>
      </dialog>
    </Card>
  );
}

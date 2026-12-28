"use client";

import { useState } from "react";
import type { CoachCard } from "@/domain/scoring/match-points";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import { COACH_CARD_LABELS } from "./EntryForms";

export type PanelTeam = {
  teamId: string;
  label: string;
  categoryLabel: string;
  forfeit: boolean;
  cardsLeft: CoachCard[];
};

export type TeamsPanelProps = {
  tournamentId: string;
  teams: PanelTeam[];
  coachCards: boolean;
  readOnly: boolean;
  declareDayForfeit: (
    tournamentId: string,
    teamId: string,
  ) => Promise<
    { ok: true; matchIds: string[]; saved: number; failed: number; closed: number } | { ok: false; message: string }
  >;
  onSaved: () => void;
};

/**
 * Équipes vues de la table : statut, cartes coachs restantes et déclaration du
 * forfait de journée (confirmation en deux temps).
 */
export function TeamsPanel(props: TeamsPanelProps) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const [pending, startTransition] = useActionTransition();

  const declare = (team: PanelTeam) =>
    startTransition(async () => {
      const r = await callAction(() => props.declareDayForfeit(props.tournamentId, team.teamId), { message: NETWORK_ACTION_MESSAGE });
      setConfirming(null);
      if (!r.ok) {
        setMessage({ alert: true, text: r.message });
        return;
      }
      const n = r.matchIds.length;
      setMessage({
        alert: r.failed > 0,
        text:
          `${team.label} : forfait pour la journée, ${n} rencontre${n > 1 ? "s" : ""} à venir marquée${n > 1 ? "s" : ""} forfait` +
          (r.saved > 0
            ? `, ${r.saved} duel${r.saved > 1 ? "s" : ""} enregistré${r.saved > 1 ? "s" : ""} (victoire de l'adversaire ou double forfait)`
            : "") +
          (r.closed > 0
            ? ` ; ${r.closed} duel${r.closed > 1 ? "s" : ""} non enregistré${r.closed > 1 ? "s" : ""} : atelier fermé`
            : "") +
          (r.failed > 0 ? ` ; ${r.failed} enregistrement${r.failed > 1 ? "s" : ""} en échec, à saisir` : "") +
          ".",
      });
      props.onSaved();
    });

  return (
    <section aria-label="Équipes" className="panel flex min-w-0 flex-col gap-3 p-4">
      <h3 className="font-heading text-3xl leading-none">Équipes, forfaits{props.coachCards ? " et cartes" : ""}</h3>
      {message && (
        <p role={message.alert ? "alert" : "status"} className="border-2 border-primary p-2 text-sm">
          {message.text}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {props.teams.map((t) => (
          <li key={t.teamId} className="flex flex-wrap items-center gap-2 border-2 border-primary/40 px-2 py-1">
            <span className="min-w-40 flex-1">
              <span className="font-semibold">{t.label}</span>{" "}
              <span className="text-sm text-muted">· {t.categoryLabel}</span>
            </span>
            {props.coachCards && (
              <span className="text-sm">
                {t.cardsLeft.length > 0
                  ? `Cartes : ${t.cardsLeft.map((c) => COACH_CARD_LABELS[c]).join(", ")}`
                  : "Aucune carte restante"}
              </span>
            )}
            {t.forfeit ? (
              <span className="border-2 border-primary px-2 py-1 text-sm font-semibold text-primary">
                Forfait
              </span>
            ) : props.readOnly ? null : confirming === t.teamId ? (
              <span className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => declare(t)}
                  disabled={pending}
                  className="min-h-11 bg-primary px-3 text-sm font-semibold text-on-primary disabled:opacity-50"
                >
                  {pending ? "Déclaration…" : "Confirmer le forfait"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(null)}
                  disabled={pending}
                  className="min-h-11 border-2 border-primary px-3 text-sm text-primary"
                >
                  Annuler
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(t.teamId)}
                disabled={pending}
                className="min-h-11 border-2 border-primary px-3 text-sm text-primary disabled:opacity-50"
              >
                Forfait pour la journée…
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { z } from "zod";
import type { EntryMatch } from "@/lib/results/entries";
import type { StaffResults } from "@/lib/results/schemas";
import { MatchEntry, resultSummary, type MatchEntryProps, type ResultTeam } from "./MatchEntry";

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

// Avant / après d'une correction : résultat canonique (une ligne par équipe).
const snapshotTeams = z.array(
  z.object({
    teamId: z.string(),
    score: z.number().nullable(),
    success: z.boolean().nullable(),
    place: z.number().nullable(),
    winner: z.boolean().nullable(),
    forfeit: z.boolean(),
    card: z.enum(["cheh", "coach_duel", "double_point"]).nullable(),
    coachDuelWon: z.boolean().nullable(),
    points: z.number(),
    goalsFor: z.number().nullable(),
    goalsAgainst: z.number().nullable(),
  }),
);

export type CorrectionDialogProps = {
  match: EntryMatch;
  corrections: StaffResults["corrections"];
  tournamentId: string;
  settings: MatchEntryProps["settings"];
  now: Date;
  /** Tournoi terminé : consultation seule. */
  readOnly: boolean;
  saveAction: MatchEntryProps["saveAction"];
  onClose: () => void;
};

/**
 * Fenêtre de la table de marque sur une rencontre : saisie ou correction
 * (`MatchEntry` en mode table, motif exigé après le délai) et historique des
 * corrections (quand, qui, motif, avant → après).
 */
export function CorrectionDialog(props: CorrectionDialogProps) {
  const { match: m, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    // Pas de close() au démontage : en développement, le double montage de StrictMode ferait arriver
    // l’événement « close » après la réouverture et fermerait le dialogue (le nœud retiré du DOM
    // quitte de lui-même la couche supérieure).
  }, []);

  const title = `${m.slotLabel}${m.start && m.end ? ` · ${hhmm.format(new Date(m.start))} – ${hhmm.format(new Date(m.end))}` : ""} · ${m.workshopLabel}`;
  const describe = (value: unknown) => {
    const parsed = snapshotTeams.safeParse(value);
    if (!parsed.success || !m.rule) return "—";
    if (parsed.data.length === 0) return "aucun résultat";
    // Ordre de la rencontre (le journal range les équipes par identifiant).
    const byId = new Map(parsed.data.map((t) => [t.teamId, t]));
    const ordered = m.teams.flatMap((t) => (byId.has(t.teamId) ? [byId.get(t.teamId) as ResultTeam] : []));
    return resultSummary(m.rule, m.teams, ordered);
  };

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[calc(100%-1.5rem)] max-w-xl border-2 border-primary bg-paper p-0 text-current shadow-[6px_6px_0_var(--color-secondary)] backdrop:bg-black/50"
    >
      <div className="flex max-h-[90vh] flex-col gap-3 overflow-y-auto p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-sm text-muted">Table de marque</p>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            className="min-h-11 border-2 border-primary px-3 text-primary"
          >
            Fermer
          </button>
        </div>
        {!m.rule ? (
          <p role="alert" className="border-2 border-primary p-2 text-sm">
            Barème de l&apos;atelier illisible : saisie impossible.
          </p>
        ) : props.readOnly ? (
          <section className="flex flex-col gap-1">
            <h3 className="font-semibold">{title}</h3>
            <p className="text-sm">
              {m.current ? resultSummary(m.rule, m.teams, m.current.teams) : "Aucun résultat saisi."}
            </p>
            <p className="text-sm text-muted">Tournoi terminé : lecture seule.</p>
          </section>
        ) : (
          <MatchEntry
            tournamentId={props.tournamentId}
            matchId={m.matchId}
            title={title}
            subtitle={[m.categoryLabel, m.locationLabel].filter(Boolean).join(" · ")}
            rule={m.rule}
            teams={m.teams}
            current={m.current}
            forfeitTeamIds={m.forfeitTeamIds}
            deadline={m.deadline}
            late={m.deadline === null || props.now.getTime() >= Date.parse(m.deadline)}
            table
            settings={props.settings}
            saveAction={props.saveAction}
          />
        )}
        <section aria-label="Historique des corrections" className="flex flex-col gap-2">
          <h3 className="font-semibold">Historique des corrections</h3>
          {props.corrections.length === 0 ? (
            <p className="text-sm text-muted">Aucune correction.</p>
          ) : (
            <ol className="flex flex-col gap-2 text-sm">
              {props.corrections.map((c, i) => (
                <li key={`${c.at}-${i}`} className="border-2 border-primary/40 p-2">
                  <p className="font-semibold">
                    {hhmm.format(new Date(c.at))}
                    {c.author ? ` · ${c.author}` : ""}
                    {c.reason ? ` · motif : ${c.reason}` : " · dans le délai"}
                  </p>
                  <p>Avant : {describe(c.before)}</p>
                  <p>Après : {describe(c.after)}</p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </dialog>
  );
}

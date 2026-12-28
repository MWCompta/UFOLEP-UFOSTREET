"use client";

import { useState } from "react";
import type { ScoringRule } from "@/domain/scoring/rules";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";

export type StoryPanelProps = {
  tournamentId: string;
  teams: { teamId: string; label: string; categoryLabel: string }[];
  /** État enregistré par équipe (absente : pas encore cochée). */
  story: Record<string, boolean>;
  /** Barème affiché ; les points enregistrés sont calculés par le serveur avec le même barème. */
  rule: Extract<ScoringRule, { type: "contract" }>;
  /** Heure limite affichée (ISO), null si inconnue. */
  deadline: string | null;
  readOnly: boolean;
  saveStory: (input: {
    tournamentId: string;
    teamId: string;
    fulfilled: boolean;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  onSaved: () => void;
};

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

/** 11 Story : une case « contrat rempli » par équipe, points du barème `contract`, enregistrée au clic. */
export function StoryPanel(props: StoryPanelProps) {
  const [pendingTeam, setPendingTeam] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, startTransition] = useActionTransition();

  const toggle = (teamId: string, fulfilled: boolean) => {
    setPendingTeam(teamId);
    setMessage(null);
    startTransition(async () => {
      const r = await callAction(() => props.saveStory({ tournamentId: props.tournamentId, teamId, fulfilled }), {
        message: NETWORK_ACTION_MESSAGE,
      });
      setPendingTeam(null);
      if (r.ok) props.onSaved();
      else setMessage(r.message);
    });
  };

  return (
    <section aria-label="11 Story" className="panel flex min-w-0 flex-col gap-3 p-4">
      <h3 className="font-heading text-3xl leading-none">11 Story</h3>
      <p className="text-sm text-muted">
        Contrat rempli : {props.rule.fulfilled} pts, sinon {props.rule.failed} pt{props.rule.failed > 1 ? "s" : ""}
        {props.deadline ? ` · à cocher avant ${hhmm.format(new Date(props.deadline))}` : ""}.
      </p>
      <ul className="grid gap-1 sm:grid-cols-2">
        {props.teams.map((t) => {
          const checked = props.story[t.teamId] === true;
          return (
            <li key={t.teamId}>
              <label className="flex min-h-11 items-center gap-2 border-2 border-primary/40 px-2">
                <input
                  type="checkbox"
                  className="size-5"
                  checked={checked}
                  disabled={props.readOnly || pendingTeam !== null}
                  onChange={(e) => toggle(t.teamId, e.target.checked)}
                />
                <span className="flex-1">
                  {t.label} <span className="text-sm text-muted">· {t.categoryLabel}</span>
                </span>
                <span className="text-sm">
                  {pendingTeam === t.teamId ? "…" : t.teamId in props.story ? (checked ? "rempli" : "non rempli") : ""}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {message && (
        <p role="alert" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}

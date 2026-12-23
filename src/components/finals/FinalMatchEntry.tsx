"use client";

import { useState, useTransition } from "react";
import {
  addExtraPeriod,
  finishMatch,
  forfeitFinal,
  reopenFinal,
  savePeriod,
  setMatchPeriods,
} from "@/app/staff/table/finals-actions";
import { decideWinner, matchScore } from "@/domain/finals/score";
import type { PeriodTemplate } from "@/domain/finals/templates";
import type { FinalsConfig } from "@/domain/tournament/finals";
import type { PublicFinalMatch, PublicFinalPeriod } from "@/lib/finals/schemas";
import type { FinalMatchCard } from "@/lib/finals/views";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { PeriodsEditor } from "./PeriodsEditor";

type Result = { ok: true } | { ok: false; message: string };
type Side = "a" | "b";
/** Brouillon d'une période : deux scores (mode score), ou vainqueur a / b / aucun (point au vainqueur). */
type Draft = { a: string; b: string; side: Side | "none" | "" };

/** Correction après la fin du tournoi (onglet Résultats) : périodes et forfaits seulement, motif obligatoire. */
export type FinalCorrection = {
  savePeriod: (input: {
    matchId: string;
    idx: number;
    scoreA: number | null;
    scoreB: number | null;
    winnerSide: Side | null;
    reason: string;
  }) => Promise<Result>;
  forfeit: (input: { matchId: string; teamId: string; reason: string }) => Promise<Result>;
};

export type FinalMatchEntryProps = {
  match: PublicFinalMatch;
  card: FinalMatchCard;
  tieBreak: FinalsConfig["tieBreak"];
  /** Rang préliminaire des qualifiés de la catégorie (règle « meilleur classement préliminaire »). */
  prelimRank: Map<string, number>;
  teamLabel: (teamId: string) => string;
  workshops: { id: string; label: string }[];
  readOnly: boolean;
  /** Relit la phase finale après une action. */
  onChanged: () => void;
  /**
   * Tournoi terminé : correction avec motif (périodes d'une rencontre terminée, forfait) ; ni
   * « Terminer », ni prolongation, ni réouverture, ni composition. Ouverte d'emblée.
   */
  correction?: FinalCorrection;
};

const MODE_LABEL: Record<PublicFinalPeriod["mode"], string> = { score: "score", winner_point: "point au vainqueur" };

const draftOf = (p: PublicFinalPeriod): Draft => ({
  a: p.scoreA === null ? "" : String(p.scoreA),
  b: p.scoreB === null ? "" : String(p.scoreB),
  side: p.mode === "winner_point" ? (p.winnerSide ?? (p.entered ? "none" : "")) : "",
});

const field = "min-h-11 w-20 rounded border border-muted bg-surface px-2 text-base";
const button = "min-h-11 rounded border px-3 font-semibold disabled:opacity-50";
const primary = `${button} border-primary bg-primary text-on-primary`;
const secondary = `${button} border-primary text-primary`;

/**
 * Une rencontre du tableau à la table de marque (spec § 5.3–5.5) : saisie par période (score, ou
 * vainqueur en « point au vainqueur »), cumul et vainqueur provisoire, « Terminer » avec la règle
 * d'égalité du tournoi (vainqueur désigné, tirs au but facultatifs, prolongation), forfait (double
 * forfait en correction), correction avec motif d'une rencontre terminée, réouverture avec motif
 * (forfait de la mauvaise équipe, double forfait), composition avant la
 * première période. Boutons désactivés pendant l'envoi ; la base fait foi.
 */
export function FinalMatchEntry(props: FinalMatchEntryProps) {
  const { match: m, card, tieBreak, prelimRank, teamLabel, readOnly, onChanged, correction } = props;
  const [open, setOpen] = useState(correction !== undefined);
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [reason, setReason] = useState("");
  const [tableWinner, setTableWinner] = useState<Side | null>(null);
  const [shootout, setShootout] = useState({ a: "", b: "" });

  const ready = m.teamA !== null && m.teamB !== null;
  const started = m.done || m.periods.some((p) => p.launchedAt !== null || p.entered);
  const nameA = m.teamA ? teamLabel(m.teamA) : card.sourceLabelA;
  const nameB = m.teamB ? teamLabel(m.teamB) : card.sourceLabelB;
  const nameOf = (side: Side) => (side === "a" ? nameA : nameB);
  const score = matchScore(
    m.periods.map((p) => ({ mode: p.mode, scoreA: p.scoreA, scoreB: p.scoreB, winner: p.winnerSide })),
  );
  const extraAdded = m.periods.some((p) => p.extra);
  const rankA = (m.teamA && prelimRank.get(m.teamA)) || Number.MAX_SAFE_INTEGER;
  const rankB = (m.teamB && prelimRank.get(m.teamB)) || Number.MAX_SAFE_INTEGER;
  const decision =
    m.stage === "pool"
      ? null
      : decideWinner(score, tieBreak, { seedA: rankA, seedB: rankB, tableWinner, extraAdded });
  // Égalité tranchée par la table : mort subite, ou après la prolongation.
  const needsTable =
    m.stage !== "pool" &&
    score.a === score.b &&
    (tieBreak === "sudden_death" || (tieBreak === "extra_time" && extraAdded));
  const reasonValue = m.done || correction ? reason : null;
  /** Correction après la fin : motif obligatoire (message de la base, sans appel). */
  const reasonMissing = () => {
    if (!correction || reason.trim() !== "") return false;
    setMessage({ alert: true, text: tournamentErrorMessage("CORRECTION_REASON_REQUIRED") });
    return true;
  };
  /**
   * Correction après la fin : la rencontre doit garder un vainqueur (elle ne peut plus être terminée de
   * nouveau). Même décision que la base (règle d'égalité, vainqueur désigné par la table conservé).
   */
  const leavesUndecided = (idx: number, scoreA: number | null, scoreB: number | null, winnerSide: Side | null) => {
    if (!correction || m.stage === "pool" || m.decidedBy === "forfeit") return false;
    const next = matchScore(
      m.periods.map((p) =>
        p.idx === idx
          ? { mode: p.mode, scoreA, scoreB, winner: winnerSide }
          : { mode: p.mode, scoreA: p.scoreA, scoreB: p.scoreB, winner: p.winnerSide },
      ),
    );
    const kept = m.decidedBy === "table" && m.winner !== null ? (m.winner === m.teamA ? "a" : "b") : null;
    const d = decideWinner(next, tieBreak, { seedA: rankA, seedB: rankB, tableWinner: kept, extraAdded });
    return d !== "a" && d !== "b";
  };
  const status = m.done ? "Terminée" : card.live ? "En cours" : ready ? "À jouer" : "En attente";

  const run = (action: () => Promise<Result>, done: string, after?: () => void) =>
    startTransition(async () => {
      const r = await action();
      if (!r.ok) {
        setMessage({ alert: true, text: r.message });
        return;
      }
      setMessage({ alert: false, text: done });
      after?.();
      onChanged();
    });

  const draft = (p: PublicFinalPeriod) => drafts[p.idx] ?? draftOf(p);
  const setDraft = (idx: number, patch: Partial<Draft>, p: PublicFinalPeriod) =>
    setDrafts((d) => ({ ...d, [idx]: { ...(d[idx] ?? draftOf(p)), ...patch } }));
  const clearDraft = (idx: number) =>
    setDrafts((d) => {
      const next = { ...d };
      delete next[idx];
      return next;
    });

  const save = (p: PublicFinalPeriod) => {
    const d = draft(p);
    let scoreA: number | null = null;
    let scoreB: number | null = null;
    let winnerSide: Side | null = null;
    if (p.mode === "score") {
      const [a, b] = [Number(d.a), Number(d.b)];
      if (d.a === "" || d.b === "" || ![a, b].every((n) => Number.isInteger(n) && n >= 0 && n <= 999)) {
        setMessage({ alert: true, text: `${p.label} : saisissez deux scores entiers (0 à 999).` });
        return;
      }
      [scoreA, scoreB] = [a, b];
    } else if (d.side === "a" || d.side === "b") {
      winnerSide = d.side;
    } else if (d.side === "none") {
      // Période nulle : deux scores égaux, jamais des scores inégaux sans vainqueur.
      [scoreA, scoreB] = [0, 0];
    } else {
      setMessage({ alert: true, text: `${p.label} : choisissez le vainqueur de la période (ou aucun).` });
      return;
    }
    if (reasonMissing()) return;
    if (leavesUndecided(p.idx, scoreA, scoreB, winnerSide)) {
      setMessage({
        alert: true,
        text: "Cette correction laisserait la rencontre sans vainqueur : elle ne peut plus être rejouée après la fin du tournoi.",
      });
      return;
    }
    run(
      () =>
        correction
          ? correction.savePeriod({ matchId: m.id, idx: p.idx, scoreA, scoreB, winnerSide, reason })
          : savePeriod({ matchId: m.id, idx: p.idx, scoreA, scoreB, winnerSide, reason: reasonValue }),
      `${p.label} enregistrée.`,
      () => clearDraft(p.idx),
    );
  };

  const finish = () => {
    const shootA = shootout.a === "" ? null : Number(shootout.a);
    const shootB = shootout.b === "" ? null : Number(shootout.b);
    const winner = needsTable && tableWinner ? (tableWinner === "a" ? m.teamA : m.teamB) : null;
    const withShootout = needsTable && shootA !== null && shootB !== null;
    if (needsTable && (shootA === null) !== (shootB === null)) {
      setMessage({ alert: true, text: "Tirs au but : saisissez les deux scores, ou aucun." });
      return;
    }
    run(
      () =>
        finishMatch({
          matchId: m.id,
          winner,
          shootoutA: withShootout ? shootA : null,
          shootoutB: withShootout ? shootB : null,
          reason: reasonValue,
        }),
      m.done ? "Résultat corrigé." : "Rencontre terminée.",
      () => {
        setTableWinner(null);
        setShootout({ a: "", b: "" });
      },
    );
  };

  const forfeit = (side: Side) => {
    const teamId = side === "a" ? m.teamA : m.teamB;
    if (!teamId || reasonMissing()) return;
    const double = m.done && m.decidedBy === "forfeit" && m.forfeitTeam !== null;
    const text = double
      ? `Déclarer aussi ${nameOf(side)} forfait ? Double forfait : la mieux classée au préliminaire avance.`
      : `Déclarer ${nameOf(side)} forfait ? L'adversaire gagne la rencontre.`;
    if (!window.confirm(text)) return;
    run(
      () =>
        correction
          ? correction.forfeit({ matchId: m.id, teamId, reason })
          : forfeitFinal({ matchId: m.id, teamId, reason: reasonValue }),
      `Forfait de ${nameOf(side)} enregistré.`,
    );
  };

  const reopen = () => {
    if (reason.trim() === "") {
      setMessage({ alert: true, text: "Indiquez le motif de la réouverture (champ ci-dessus)." });
      return;
    }
    if (
      !window.confirm(
        `Rouvrir ${m.label} ? Le résultat (vainqueur, forfait, tirs au but) est effacé, les périodes saisies sont gardées ; l'équipe placée dans la rencontre suivante en est retirée.`,
      )
    )
      return;
    run(() => reopenFinal({ matchId: m.id, reason }), "Rencontre rouverte : terminez-la de nouveau.", () => setReason(""));
  };

  const savePeriods = (periods: PeriodTemplate[]) =>
    run(() => setMatchPeriods({ matchId: m.id, periods }), "Composition enregistrée.", () => setEditing(false));

  const resultText = (() => {
    if (!m.done) return null;
    if (m.decidedBy === "forfeit")
      return m.forfeitTeam === null
        ? `Double forfait : ${m.winner ? teamLabel(m.winner) : "?"} avance`
        : `Forfait de ${teamLabel(m.forfeitTeam)}`;
    if (m.winner === null) return "Match nul";
    const shoot = card.shootout ? ` (tirs au but ${card.shootout.a}–${card.shootout.b})` : "";
    return `Vainqueur : ${teamLabel(m.winner)}${shoot}`;
  })();

  return (
    <li className="flex min-w-0 flex-col gap-2 rounded border border-muted p-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {m.label} · <span className="text-muted">{status}</span>
          </p>
          <p className="break-words">
            {nameA} <span className="font-semibold tabular-nums">{card.score.a}</span> –{" "}
            <span className="font-semibold tabular-nums">{card.score.b}</span> {nameB}
          </p>
          {resultText && <p className="text-sm">{resultText}</p>}
        </div>
        <button type="button" className={secondary} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Fermer" : readOnly ? "Détails" : m.done || correction ? "Détails / corriger" : "Saisir"}
        </button>
      </div>

      {open && (
        <div className="flex flex-col gap-3">
          {message && (
            <p role={message.alert ? "alert" : "status"} className="rounded border border-primary p-2 text-sm">
              {message.text}
            </p>
          )}

          {!readOnly && (m.done || (correction && ready)) && (
            <label className="flex flex-col gap-1 text-sm">
              {correction
                ? "Motif de la correction (obligatoire)"
                : "Motif de la correction (obligatoire pour modifier ou rouvrir une rencontre terminée)"}
              <input
                className="min-h-11 w-full rounded border border-muted bg-surface px-2 text-base"
                value={reason}
                maxLength={500}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          )}

          {editing ? (
            <PeriodsEditor
              periods={m.periods.map((p) => ({
                label: p.label,
                minutes: p.minutes,
                mode: p.mode,
                workshopId: p.workshopId,
              }))}
              workshops={props.workshops}
              pending={pending}
              onSave={savePeriods}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <ol className="flex flex-col gap-2" aria-label={`Périodes, ${m.label}`}>
              {m.periods.map((p) => {
                const d = draft(p);
                const where = props.workshops.find((w) => w.id === p.workshopId)?.label;
                return (
                  <li key={p.idx} className="flex flex-col gap-2 rounded border border-muted p-2">
                    <p className="text-sm">
                      <span className="font-semibold">
                        {p.idx + 1}. {p.label}
                      </span>{" "}
                      · {p.minutes} min · {MODE_LABEL[p.mode]}
                      {where ? ` · ${where}` : ""}
                      {p.entered ? " · saisie" : p.launchedAt ? " · lancée" : ""}
                    </p>
                    {ready && !readOnly && (!correction || m.done) && (
                      <div className="flex flex-wrap items-end gap-2">
                        {p.mode === "score" ? (
                          <>
                            <label className="flex flex-col gap-1 text-sm">
                              <span className="max-w-32 truncate">{nameA}</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={999}
                                className={field}
                                value={d.a}
                                onChange={(e) => setDraft(p.idx, { a: e.target.value }, p)}
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-sm">
                              <span className="max-w-32 truncate">{nameB}</span>
                              <input
                                type="number"
                                inputMode="numeric"
                                min={0}
                                max={999}
                                className={field}
                                value={d.b}
                                onChange={(e) => setDraft(p.idx, { b: e.target.value }, p)}
                              />
                            </label>
                          </>
                        ) : (
                          <fieldset className="flex min-w-0 flex-wrap gap-3 text-sm">
                            <legend className="sr-only">Vainqueur de la période {p.idx + 1}</legend>
                            {(["a", "b", "none"] as const).map((side) => (
                              <label key={side} className="flex min-h-11 items-center gap-1">
                                <input
                                  type="radio"
                                  name={`${m.id}-${p.idx}`}
                                  checked={d.side === side}
                                  onChange={() => setDraft(p.idx, { side }, p)}
                                />
                                <span className="max-w-40 truncate">{side === "none" ? "Aucun" : nameOf(side)}</span>
                              </label>
                            ))}
                          </fieldset>
                        )}
                        <button type="button" className={primary} disabled={pending} onClick={() => save(p)}>
                          Enregistrer
                        </button>
                        {p.entered && !m.done && (
                          <button
                            type="button"
                            className={secondary}
                            disabled={pending}
                            onClick={() =>
                              run(
                                () =>
                                  savePeriod({ matchId: m.id, idx: p.idx, scoreA: null, scoreB: null, winnerSide: null }),
                                `${p.label} effacée.`,
                                () => clearDraft(p.idx),
                              )
                            }
                          >
                            Effacer
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}

          {ready && (
            <p className="text-sm">
              Cumul : {nameA} {score.a} – {score.b} {nameB}
              {score.a !== score.b ? ` · en tête : ${nameOf(score.a > score.b ? "a" : "b")}` : " · égalité"}
              {!score.complete && " (périodes à saisir)"}
            </p>
          )}

          {ready && !readOnly && !correction && score.complete && !editing && (
            <div className="flex flex-col gap-2 rounded border border-muted p-2">
              {m.stage === "pool" ? (
                <p className="text-sm">
                  {score.a === score.b ? "Match nul (poule finale)." : `Vainqueur : ${nameOf(score.a > score.b ? "a" : "b")}.`}
                </p>
              ) : !needsTable && (decision === "a" || decision === "b") ? (
                <p className="text-sm">
                  {score.a === score.b && tieBreak === "preliminary_rank"
                    ? `Égalité : ${nameOf(decision)} avance (meilleur classement préliminaire).`
                    : `Vainqueur : ${nameOf(decision)}.`}
                </p>
              ) : null}
              {decision === "needs_extra" && (
                <>
                  <p className="text-sm">Égalité au cumul : la règle du tournoi prévoit une prolongation.</p>
                  <button
                    type="button"
                    className={primary}
                    disabled={pending}
                    onClick={() => run(() => addExtraPeriod(m.id), "Prolongation ajoutée : lancez-la au chrono.")}
                  >
                    Ajouter une prolongation
                  </button>
                </>
              )}
              {needsTable && (
                <fieldset className="flex flex-col gap-2 text-sm">
                  <legend className="font-semibold">
                    Égalité{extraAdded ? " après prolongation" : ""} : désignez le vainqueur (mort subite, tirs au but)
                  </legend>
                  <div className="flex flex-wrap gap-3">
                    {(["a", "b"] as const).map((side) => (
                      <label key={side} className="flex min-h-11 items-center gap-1">
                        <input
                          type="radio"
                          name={`${m.id}-winner`}
                          checked={tableWinner === side}
                          onChange={() => setTableWinner(side)}
                        />
                        <span className="max-w-40 truncate">{nameOf(side)}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <span className="w-full">Tirs au but (facultatif, hors cumul) :</span>
                    {(["a", "b"] as const).map((side) => (
                      <label key={side} className="flex flex-col gap-1">
                        <span className="max-w-32 truncate">{nameOf(side)}</span>
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={99}
                          className={field}
                          value={shootout[side]}
                          onChange={(e) => setShootout((s) => ({ ...s, [side]: e.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {decision !== "needs_extra" && (
                <button
                  type="button"
                  className={primary}
                  disabled={pending || (needsTable && tableWinner === null)}
                  onClick={finish}
                >
                  {m.done ? "Corriger le résultat" : "Terminer la rencontre"}
                </button>
              )}
            </div>
          )}

          {ready && !readOnly && !editing && (
            <div className="flex flex-wrap gap-2">
              {m.done && m.decidedBy === "forfeit" && m.forfeitTeam !== null ? (
                <button
                  type="button"
                  className={secondary}
                  disabled={pending}
                  onClick={() => forfeit(m.forfeitTeam === m.teamA ? "b" : "a")}
                >
                  Forfait aussi de {nameOf(m.forfeitTeam === m.teamA ? "b" : "a")} (double forfait)
                </button>
              ) : (
                (m.decidedBy !== "forfeit" || !m.done) &&
                (["a", "b"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className={secondary}
                    disabled={pending}
                    onClick={() => forfeit(side)}
                  >
                    Forfait de {nameOf(side)}
                  </button>
                ))
              )}
            </div>
          )}

          {ready && !readOnly && !correction && !editing && m.done && (
            <button type="button" className={`${secondary} self-start`} disabled={pending} onClick={reopen}>
              Rouvrir la rencontre
            </button>
          )}

          {!readOnly && !correction && !started && !editing && (
            <button type="button" className={`${secondary} self-start`} disabled={pending} onClick={() => setEditing(true)}>
              Modifier la composition
            </button>
          )}
        </div>
      )}
    </li>
  );
}

"use client";

import { useState } from "react";
import { computeMatchPoints, validateEntries, type CoachCard } from "@/domain/scoring/match-points";
import type { ScoringRule } from "@/domain/scoring/rules";
import { callAction } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import { availableCards, CARD_FORFEIT_LOCKED, forfeitWithStoredCard, matchCards } from "@/lib/results/card-usage";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";
import { useCardUsage } from "./CardUsage";
import { CardFields, ForfeitFields, TeamFields, type FormEntry, type FormTeam } from "./EntryForms";

export type ResultTeam = {
  teamId: string;
  score: number | null;
  success: boolean | null;
  place: number | null;
  winner: boolean | null;
  forfeit: boolean;
  card: CoachCard | null;
  coachDuelWon: boolean | null;
  points: number;
  goalsFor?: number | null;
  goalsAgainst?: number | null;
};
export type EntryCurrent = { version: number; enteredBy: string | null; updatedAt: string; teams: ResultTeam[] };

export type MatchEntryProps = {
  tournamentId: string;
  matchId: string;
  title: string;
  subtitle: string;
  rule: ScoringRule;
  teams: (FormTeam & { cardsLeft: CoachCard[] })[];
  current: EntryCurrent | null;
  forfeitTeamIds: string[];
  deadline: string | null;
  /** Délai dépassé au rendu de la page (heure du serveur). */
  late: boolean;
  /** Table de marque (ou staff complet) : saisit après le délai, corrige avec motif. */
  table: boolean;
  settings: { forfeitPoints: number; forfeitScore: number; coachCards: boolean };
  /**
   * Correction après la fin du tournoi (onglet Résultats) : motif toujours obligatoire, cartes coachs
   * non corrigeables (renvoyées telles qu'enregistrées), `onSaved` après chaque enregistrement.
   */
  closed?: boolean;
  onSaved?: () => void;
  saveAction: (input: {
    tournamentId: string;
    matchId: string;
    expectedVersion: number;
    entries: FormEntry[];
    reason?: string;
  }) => Promise<{ ok: true; version: number } | { ok: false; code: string; message: string; current?: unknown }>;
};

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const at = (iso: string | null) => (iso ? hhmm.format(new Date(iso)) : "");

function fromCurrent(
  teams: FormTeam[],
  current: EntryCurrent | null,
  forfeitTeamIds: string[],
): Record<string, FormEntry> {
  const byTeam = new Map((current?.teams ?? []).map((t) => [t.teamId, t]));
  return Object.fromEntries(
    teams.map((t): [string, FormEntry] => {
      const c = byTeam.get(t.teamId);
      if (!c) return [t.teamId, { teamId: t.teamId, forfeit: forfeitTeamIds.includes(t.teamId) }];
      return [
        t.teamId,
        {
          teamId: t.teamId,
          score: c.score ?? undefined,
          success: c.success ?? undefined,
          place: c.place ?? undefined,
          winner: c.winner ?? undefined,
          forfeit: c.forfeit,
          card: c.card,
          coachDuelWon: c.coachDuelWon,
        },
      ];
    }),
  );
}

function isCurrent(v: unknown): v is EntryCurrent {
  return typeof v === "object" && v !== null && Array.isArray((v as EntryCurrent).teams);
}

/** Résumé lisible d'un résultat enregistré (conflit, historique des corrections). */
export function resultSummary(rule: ScoringRule, teams: FormTeam[], result: ResultTeam[]): string {
  const label = new Map(teams.map((t) => [t.teamId, t.label]));
  return result
    .map((t) => {
      const detail = t.forfeit
        ? "forfait"
        : rule.type === "versus"
          ? t.goalsFor != null && t.goalsAgainst != null
            ? `score ${t.goalsFor}–${t.goalsAgainst}`
            : `score ${t.score ?? "—"}`
          : rule.type === "ranking"
            ? `${t.place === 1 ? "1re" : `${t.place}e`} place`
            : rule.type === "winners"
              ? t.winner
                ? "gagnant·e"
                : "non gagnant·e"
              : t.success
                ? rule.type === "contract"
                  ? "rempli"
                  : "réussi"
                : rule.type === "contract"
                  ? "non rempli"
                  : "échoué";
      return `${label.get(t.teamId) ?? "Équipe"} : ${detail}, ${t.points} pts`;
    })
    .join(" · ");
}

type Feedback =
  | { kind: "error"; message: string }
  | { kind: "conflict"; message: string; current: EntryCurrent | null };

/** Saisie d'une rencontre sur téléphone : formulaire du barème, points avant « Valider », forfait, cartes. */
export function MatchEntry(props: MatchEntryProps) {
  const { rule, teams, settings, table, late, closed = false } = props;
  const [version, setVersion] = useState(props.current?.version ?? 0);
  const [entries, setEntries] = useState(() => fromCurrent(teams, props.current, props.forfeitTeamIds));
  const [dirty, setDirty] = useState(false);
  const [showForfeit, setShowForfeit] = useState(() => Object.values(entries).some((e) => e.forfeit));
  const [showCards, setShowCards] = useState(() => Object.values(entries).some((e) => e.card));
  const [reason, setReason] = useState("");
  const [reasonAsked, setReasonAsked] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [pending, startTransition] = useActionTransition();
  // Cartes de cette rencontre au chargement (absentes des cartes restantes lues alors) et en
  // base depuis le dernier enregistrement : toujours proposées (re-saisie, retrait, échange).
  // Les enregistrements sont partagés avec les autres rencontres de l'écran (`CardUsageProvider`).
  const usage = useCardUsage();
  const [loadedCards] = useState(() => matchCards(props.current?.teams ?? []));
  const [storedCards, setStoredCards] = useState(loadedCards);
  const share = (teamsNow: { teamId: string; card?: CoachCard | null; forfeit?: boolean }[]) => {
    const now = matchCards(teamsNow);
    usage?.report(props.matchId, storedCards, now);
    setStoredCards(now);
  };

  const ordered = teams.map((t) => entries[t.teamId] ?? { teamId: t.teamId });
  const invalid = validateEntries(rule, ordered);
  const points = invalid ? null : computeMatchPoints(rule, ordered, settings);
  const scorerLocked = !table && late;
  const needsReason = closed || (table && version > 0 && (late || reasonAsked));
  const disabled = pending || scorerLocked;

  const patch = (teamId: string, p: Partial<FormEntry>) => {
    setEntries((prev) => ({ ...prev, [teamId]: { ...(prev[teamId] ?? { teamId }), ...p } }));
    setDirty(true);
    setFeedback(null);
  };

  const available: Record<string, CoachCard[]> = Object.fromEntries(
    teams.map((t) => {
      const own = [loadedCards[t.teamId], storedCards[t.teamId]].filter((c): c is CoachCard => !!c);
      const base = [...t.cardsLeft, ...own];
      const cards = new Set<CoachCard>(usage ? availableCards(t.teamId, props.matchId, base, usage.changes) : base);
      for (const c of [storedCards[t.teamId], entries[t.teamId]?.card]) if (c) cards.add(c);
      return [t.teamId, (["cheh", "coach_duel", "double_point"] as const).filter((c) => cards.has(c))];
    }),
  );

  const submit = () => {
    if (pending || invalid) return;
    if (closed && forfeitWithStoredCard(ordered, storedCards)) {
      setFeedback({ kind: "error", message: CARD_FORFEIT_LOCKED });
      return;
    }
    if (needsReason && reason.trim() === "") {
      setFeedback({
        kind: "error",
        message: tournamentErrorMessage(closed ? "CORRECTION_REASON_REQUIRED" : "REASON_REQUIRED"),
      });
      return;
    }
    startTransition(async () => {
      // Sans réseau : refus NETWORK affiché, saisie et version gardées pour un nouvel essai (un
      // envoi parti malgré tout puis rejoué à l'identique est reconnu par la base, sans conflit).
      const r = await callAction(() =>
        props.saveAction({
          tournamentId: props.tournamentId,
          matchId: props.matchId,
          expectedVersion: version,
          entries: ordered,
          ...(needsReason ? { reason: reason.trim() } : {}),
        }),
      );
      if (r.ok) {
        setVersion(r.version);
        share(ordered);
        setDirty(false);
        setReason("");
        setReasonAsked(false);
        setFeedback(null);
        props.onSaved?.();
        return;
      }
      if (r.code === "REASON_REQUIRED") setReasonAsked(true);
      if (r.code === "RESULT_VERSION_CONFLICT") {
        const current = "current" in r ? r.current : null;
        setFeedback({ kind: "conflict", message: r.message, current: isCurrent(current) ? current : null });
        return;
      }
      setFeedback({ kind: "error", message: r.message });
    });
  };

  const resume = (current: EntryCurrent) => {
    setVersion(current.version);
    setEntries(fromCurrent(teams, current, []));
    share(current.teams);
    setShowForfeit(current.teams.some((t) => t.forfeit));
    setShowCards(current.teams.some((t) => t.card));
    setDirty(false);
    setFeedback(null);
  };

  const status = closed
    ? dirty
      ? "Modification non enregistrée"
      : version > 0
        ? "Résultat enregistré ✓"
        : "Aucun résultat enregistré"
    : version > 0 && !dirty
      ? late
        ? table
          ? "Enregistré ✓ · délai passé : correction avec motif"
          : "Enregistré ✓ · délai passé : seule la table de marque peut corriger"
        : `Enregistré ✓ · modifiable jusqu'à ${at(props.deadline)}`
      : scorerLocked
        ? "Délai de saisie passé : la table de marque saisit ce résultat."
        : version > 0
          ? "Modification non enregistrée"
          : late
            ? "Saisie tardive : délai de l'animateur·rice passé"
            : props.deadline
              ? `À saisir avant ${at(props.deadline)}`
              : "À saisir";

  const label = new Map(teams.map((t) => [t.teamId, t.label]));

  return (
    <article className="flex flex-col gap-3 border-2 border-primary bg-background p-3" aria-label={props.title}>
      <header>
        <h3 className="font-semibold">{props.title}</h3>
        <p className="text-sm text-muted">{props.subtitle}</p>
      </header>

      <ul className="flex flex-col gap-3">
        {teams.map((t) => (
          <li key={t.teamId} className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-base font-semibold">{t.label}</span>
            <TeamFields
              rule={rule}
              team={t}
              entry={entries[t.teamId] ?? { teamId: t.teamId }}
              teamCount={teams.length}
              onChange={patch}
              disabled={disabled}
            />
          </li>
        ))}
      </ul>

      <p aria-live="polite" className="font-semibold">
        {points
          ? `→ ${points.map((p) => `${label.get(p.teamId)} ${p.points} pt${p.points > 1 ? "s" : ""}`).join(" · ")}`
          : invalid === "RESULT_INCOMPLETE"
            ? "Résultat incomplet"
            : "Résultat invalide"}
      </p>

      {showForfeit && <ForfeitFields teams={teams} entries={entries} onChange={patch} disabled={disabled} />}
      {closed && Object.values(entries).some((e) => e.card) && (
        <p className="text-sm text-muted">Cartes coachs jouées : non corrigeables après la fin du tournoi.</p>
      )}
      {showCards && settings.coachCards && !closed && (
        <CardFields teams={teams} entries={entries} available={available} onChange={patch} disabled={disabled} />
      )}

      {needsReason && (
        <label className="flex flex-col gap-1 text-sm">
          {closed ? "Motif de la correction (obligatoire)" : "Motif de la correction (obligatoire après le délai)"}
          <textarea
            className="border-2 border-primary bg-background px-3 py-2 text-base"
            maxLength={500}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={pending}
          />
        </label>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={disabled || invalid !== null || (version > 0 && !dirty)}
          className="min-h-12 flex-1 border-2 border-primary bg-primary px-4 pt-1 font-heading text-2xl leading-none tracking-wide text-secondary disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Enregistrement…" : "Valider"}
        </button>
        <button
          type="button"
          aria-expanded={showForfeit}
          onClick={() => setShowForfeit((v) => !v)}
          disabled={disabled}
          className="min-h-12 border-2 border-primary px-3 text-primary disabled:opacity-50"
        >
          Forfait…
        </button>
        {settings.coachCards && !closed && (
          <button
            type="button"
            aria-expanded={showCards}
            onClick={() => setShowCards((v) => !v)}
            disabled={disabled}
            className="min-h-12 border-2 border-primary px-3 text-primary disabled:opacity-50"
          >
            Carte coach…
          </button>
        )}
      </div>

      <p role="status" className="text-sm">
        {status}
      </p>

      {feedback?.kind === "error" && (
        <p role="alert" className="border-2 border-primary p-2 text-sm">
          {feedback.message}
        </p>
      )}
      {feedback?.kind === "conflict" && (
        <div role="alert" className="flex flex-col gap-2 border-2 border-primary p-2 text-sm">
          <p>{feedback.message}</p>
          {feedback.current ? (
            <>
              <p>
                Résultat actuel
                {feedback.current.enteredBy ? ` (saisi par ${feedback.current.enteredBy}` : " ("}
                {feedback.current.enteredBy ? ", " : ""}à {at(feedback.current.updatedAt)}) :{" "}
                {resultSummary(rule, teams, feedback.current.teams)}
              </p>
              <button
                type="button"
                onClick={() => resume(feedback.current as EntryCurrent)}
                className="min-h-12 border-2 border-primary px-3 font-semibold text-primary"
              >
                Reprendre
              </button>
            </>
          ) : (
            <p>Rechargez la page pour voir le résultat actuel.</p>
          )}
        </div>
      )}
    </article>
  );
}

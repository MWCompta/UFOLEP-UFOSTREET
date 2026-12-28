"use client";

import { useEffect, useState } from "react";
import { launchFinalPeriods } from "@/app/(tournoi)/staff/table/finals-actions";
import { launchSlot, pauseLive, resumeLive, setDelay, stopLive } from "@/app/(tournoi)/staff/table/live-actions";
import { nextSlot, type SlotRef } from "@/domain/live/clock";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { callAction, NETWORK_ACTION_MESSAGE } from "@/lib/actions/call-action";
import { useActionTransition } from "@/lib/actions/use-action-transition";
import type { PublicFinals } from "@/lib/finals/schemas";
import {
  defaultFinalSeries,
  finalCandidateLabel,
  finalLaunchDay,
  finalPeriodCandidates,
  sharesTeam,
} from "@/lib/finals/views";
import { daySeconds, panelActions } from "@/lib/live/display";
import type { PublicLive } from "@/lib/live/schemas";
import { nowFromServer } from "@/lib/live/server-clock";
import { DelayBanner } from "./DelayBanner";
import { LiveClock } from "./LiveClock";
import { ScreenControls } from "./ScreenControls";
import { WorkshopClosure } from "./WorkshopClosure";

const hhmm = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const parisDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" });

type Result = { ok: true } | { ok: false; message: string };
type Entry = PublishedSnapshot["timeline"][number];

const slotOf = (e: Entry): SlotRef =>
  e.kind === "round"
    ? { dayIndex: e.dayIndex, kind: "round", round: e.round, breakIndex: null }
    : { dayIndex: e.dayIndex, kind: "break", round: null, breakIndex: e.breakIndex };
const keyOf = (s: SlotRef) => `${s.kind}:${s.kind === "round" ? s.round : s.breakIndex}`;
const sameSlot = (a: SlotRef, b: SlotRef) => a.dayIndex === b.dayIndex && keyOf(a) === keyOf(b);

const STATUS_TEXT: Record<PublicLive["state"]["status"], string> = {
  idle: "Aucun créneau lancé",
  running: "En cours",
  paused: "En pause",
  over: "Créneau terminé, en attente du suivant",
};

export type LivePanelProps = {
  tournamentId: string;
  slug: string;
  /** Planning publié (créneaux, références du retard). */
  snapshot: PublishedSnapshot;
  /** Même planning décalé du retard (heures affichées). */
  shifted: PublishedSnapshot;
  live: PublicLive | null;
  offsetMs: number;
  /** Heure du serveur (dernière lecture) : jour en cours. */
  now: Date;
  /** Relit le déroulé après une action. */
  refresh: () => void;
  /** Tournoi terminé : seul l'écran géant se pilote encore (podium). */
  readOnly: boolean;
  /** Phase finale lue (`public_finals`) : périodes à lancer ; null sans tableau. */
  finals: PublicFinals | null;
  /** Relit la phase finale après un lancement de périodes. */
  refreshFinals: () => void;
  teamLabel: (teamId: string) => string;
  categoryLabel: (categoryId: string) => string;
};

/**
 * Pilotage du déroulé par la table de marque (spec § 5.1–5.4) : chrono, lancement
 * d'un créneau du jour (proposé : le premier pas encore lancé), pause, reprise,
 * arrêt, retard du jour, fermeture d'atelier et écran géant. Les créneaux proposés
 * sont ceux du jour (heure de Paris, horloge du serveur) : la base refuse un créneau
 * prévu à plus de 6 h. Boutons désactivés pendant l'envoi (double clic), et « Lancer »
 * tant que la relecture ne montre pas le créneau qui vient d'être lancé. Statut et
 * boutons suivent le chrono (réévalué chaque seconde) : un créneau écoulé de lui-même
 * est terminé, même si l'état enregistré dit encore « en cours ».
 */
export function LivePanel(props: LivePanelProps) {
  const { tournamentId, snapshot, shifted, live, offsetMs, now, refresh, readOnly } = props;
  const [pending, startTransition] = useActionTransition();
  const [message, setMessage] = useState<{ alert: boolean; text: string } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [minutesInput, setMinutesInput] = useState<string | null>(null);
  const [fromInput, setFromInput] = useState<string | null>(null);
  // Créneau lancé par ce panneau, en attendant que la relecture le montre.
  const [justLaunched, setJustLaunched] = useState<SlotRef | null>(null);
  // Périodes de phase finale cochées par la table (null : série proposée par défaut).
  const [pickedFinals, setPickedFinals] = useState<Set<string> | null>(null);
  // Périodes lancées par ce panneau (clé → lancement précédent), en attendant que la relecture
  // montre leur nouveau lancement (une relance reste candidate : on compare launchedAt).
  const [justLaunchedFinals, setJustLaunchedFinals] = useState<Map<string, string | null> | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    const tick = setInterval(() => setTick((n) => n + 1), 1_000);
    return () => clearInterval(tick);
  }, []);

  const today = snapshot.days.find((d) => d.date === parisDate.format(now))?.dayIndex ?? null;
  // Index conservés : shiftSnapshot garde l'ordre du déroulé.
  const entries = snapshot.timeline
    .map((e, i) => ({ entry: e, shiftedStart: shifted.timeline[i]?.start ?? e.start, slot: slotOf(e) }))
    .filter((x) => x.entry.dayIndex === today);
  const launched = live?.launched ?? [];
  const awaitingReread = justLaunched !== null && !launched.some((l) => sameSlot(l, justLaunched));
  // Proposé : le premier créneau du jour non lancé qui suit le dernier lancé (ordre du
  // déroulé) ; sinon le premier non lancé du jour (nextSlot).
  const lastLaunched = entries.reduce((last, x, i) => (launched.some((l) => sameSlot(l, x.slot)) ? i : last), -1);
  const proposed =
    today === null
      ? null
      : (entries.slice(lastLaunched + 1).find((x) => !launched.some((l) => sameSlot(l, x.slot)))?.slot ??
        nextSlot(snapshot, today, launched));
  const selectedKey = picked ?? (proposed ? keyOf(proposed) : (entries[0] && keyOf(entries[0].slot)) || "");
  const selected = entries.find((x) => keyOf(x.slot) === selectedKey) ?? null;

  const finalKey = (s: { matchId: string; idx: number }) => `${s.matchId}:${s.idx}`;
  const finalCandidates = props.finals ? finalPeriodCandidates(props.finals) : [];
  const checkedFinals =
    pickedFinals ?? new Set(props.finals ? defaultFinalSeries(props.finals).map(finalKey) : []);
  // Relance impossible tant que la période est en jeu (créneau en cours ou en pause, temps non écoulé) :
  // la table arrête d'abord le créneau (live_launch_final refuse sinon).
  const liveStatus = live ? panelActions(live.state, nowFromServer(offsetMs)).status : "idle";
  const inPlay = (c: { matchId: string; idx: number; relaunch: boolean }) =>
    c.relaunch &&
    (liveStatus === "running" || liveStatus === "paused") &&
    live?.state.slot?.kind === "final" &&
    live.state.finalSlots.some((s) => s.matchId === c.matchId && s.idx === c.idx);
  const finalSeries = finalCandidates.filter((c) => checkedFinals.has(finalKey(c)) && !inPlay(c));
  const awaitingFinals =
    justLaunchedFinals !== null &&
    finalCandidates.some((c) => justLaunchedFinals.has(finalKey(c)) && justLaunchedFinals.get(finalKey(c)) === c.launchedAt);
  const sharedTeam = sharesTeam(finalSeries);

  const state = live?.state;
  const actions = panelActions(state ?? null, nowFromServer(offsetMs));
  const status = actions.status;
  const delays = live?.delays ?? [];
  const todayDelay = today === null ? undefined : delays.find((d) => d.dayIndex === today);
  const currentMinutes = today === null ? 0 : Math.round(daySeconds(delays, today) / 60);
  // Référence du retard : celle déjà enregistrée, sinon le créneau en cours, sinon le proposé.
  const refSlot = state?.slot && state.slot.dayIndex === today ? state.slot : proposed;
  const refEntry =
    (todayDelay && entries.find((x) => Date.parse(x.entry.start) === Date.parse(todayDelay.fromStart))) ||
    (refSlot && entries.find((x) => sameSlot(x.slot, refSlot))) ||
    entries[0];
  const fromStart = fromInput ?? refEntry?.entry.start ?? "";

  const run = (action: () => Promise<Result>, done?: string, after?: () => void) =>
    startTransition(async () => {
      const r = await callAction(action, { message: NETWORK_ACTION_MESSAGE });
      if (!r.ok) {
        setMessage({ alert: true, text: r.message });
        return;
      }
      setMessage(done ? { alert: false, text: done } : null);
      after?.();
      refresh();
    });

  const launch = () => {
    if (!selected || awaitingReread) return;
    const label = selected.entry.label;
    if (actions.confirmLaunch && !window.confirm(`Le créneau en cours sera terminé. Lancer « ${label} » ?`)) return;
    const slot = selected.slot;
    run(
      () => launchSlot({ tournamentId, slot }),
      `« ${label} » lancé.`,
      () => {
        setPicked(null);
        setJustLaunched(slot);
      },
    );
  };

  const launchFinals = () => {
    if (finalSeries.length === 0 || awaitingFinals || sharedTeam) return;
    const relaunched = finalSeries.filter((c) => c.relaunch);
    const confirmText = [
      actions.confirmLaunch ? "Le créneau en cours sera terminé." : null,
      relaunched.length > 0
        ? `Relance : ${relaunched.map((c) => `${c.matchLabel}, période ${c.idx + 1}`).join(" ; ")} repart de zéro.`
        : null,
    ].filter((t) => t !== null);
    if (confirmText.length > 0 && !window.confirm(`${confirmText.join(" ")} Lancer la période ?`)) return;
    const slots = finalSeries.map(({ matchId, idx, relaunch }) => ({ matchId, idx, relaunch }));
    const dayIndex = finalLaunchDay(snapshot, now);
    const longest = Math.max(...finalSeries.map((c) => c.minutes));
    run(
      () => launchFinalPeriods(tournamentId, dayIndex, slots),
      `Période lancée (${longest} min) : ${slots.length} rencontre${slots.length > 1 ? "s" : ""}.`,
      () => {
        setPickedFinals(null);
        setJustLaunchedFinals(new Map(finalSeries.map((c) => [finalKey(c), c.launchedAt])));
        props.refreshFinals();
      },
    );
  };

  const saveDelay = (minutes: number, from: string) =>
    run(
      () => setDelay({ tournamentId, dayIndex: today as number, minutes, fromStart: from }),
      minutes === 0 ? "Retard remis à zéro." : `Retard du jour : ${minutes > 0 ? "+" : ""}${minutes} min.`,
      () => {
        setMinutesInput(null);
        setFromInput(null);
      },
    );
  const bump = (step: number) => {
    if (!refEntry) return;
    saveDelay(Math.max(-360, Math.min(360, currentMinutes + step)), todayDelay?.fromStart ?? refEntry.entry.start);
  };

  const button = "min-h-11 border-2 border-primary px-3 pt-1.5 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
  const primary = `${button} bg-primary text-on-primary sticker-accent`;
  const secondary = `${button} bg-background text-text`;

  return (
    <section aria-label="Déroulé en direct" className="panel flex min-w-0 flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-3xl leading-none">Déroulé en direct</h2>
        <p className="text-sm font-semibold">
          {!live
            ? "Lecture du déroulé…"
            : status === "over" && state?.slot?.kind === "final"
              ? "Fin de la période"
              : STATUS_TEXT[status]}
        </p>
      </div>
      <LiveClock live={live} offsetMs={offsetMs} snapshot={snapshot} size="large" />
      {today !== null && <DelayBanner delays={delays} dayIndex={today} />}
      {message && (
        <p role={message.alert ? "alert" : "status"} className="border-2 border-primary p-2 text-sm">
          {message.text}
        </p>
      )}

      {!readOnly && live && (
        <>
          {today === null ? (
            <p className="text-sm text-muted">Aucun créneau prévu aujourd&apos;hui : rien à lancer.</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                Créneau à lancer
                <select
                  className="min-h-11 max-w-full border-2 border-primary/40 bg-paper px-2 text-base"
                  value={selectedKey}
                  onChange={(e) => setPicked(e.target.value)}
                >
                  {entries.map((x) => {
                    const done = launched.some((l) => sameSlot(l, x.slot));
                    return (
                      <option key={keyOf(x.slot)} value={keyOf(x.slot)}>
                        {x.entry.label} · {hhmm.format(new Date(x.shiftedStart))}
                        {done ? " (déjà lancé)" : ""}
                      </option>
                    );
                  })}
                </select>
              </label>
              <button
                type="button"
                className={primary}
                disabled={pending || !selected || awaitingReread}
                onClick={launch}
              >
                Lancer {selected?.entry.label ?? ""}
              </button>
            </div>
          )}
          {!proposed && today !== null && (
            <p className="text-sm text-muted">Tous les créneaux du jour ont été lancés.</p>
          )}

          {finalCandidates.length > 0 && (
            <fieldset className="flex flex-col gap-2 border-2 border-primary/40 p-2">
              <legend className="px-1 text-sm font-semibold">Phase finale : périodes à lancer</legend>
              <ul className="flex flex-col gap-1">
                {finalCandidates.map((c) => {
                  const key = finalKey(c);
                  return (
                    <li key={key}>
                      <label className="flex min-h-11 items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="mt-1"
                          disabled={inPlay(c)}
                          checked={checkedFinals.has(key) && !inPlay(c)}
                          onChange={(e) => {
                            const next = new Set(checkedFinals);
                            if (e.target.checked) next.add(key);
                            else next.delete(key);
                            setPickedFinals(next);
                          }}
                        />
                        <span className="min-w-0 break-words">
                          {props.categoryLabel(c.categoryId)} · {c.matchLabel} : {props.teamLabel(c.teamA)} contre{" "}
                          {props.teamLabel(c.teamB)} · {finalCandidateLabel(c)} « {c.periodLabel} » ({c.minutes}{" "}
                          min){inPlay(c) && " — en jeu : arrêtez le créneau pour la relancer"}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {sharedTeam && (
                <p role="alert" className="text-sm">
                  Deux rencontres cochées ont une équipe en commun : une équipe ne joue qu&apos;une rencontre à la
                  fois.
                </p>
              )}
              <button
                type="button"
                className={`${primary} self-start`}
                disabled={pending || finalSeries.length === 0 || awaitingFinals || sharedTeam}
                onClick={launchFinals}
              >
                Lancer la période
              </button>
              <p className="text-xs text-muted">
                Durée : la plus longue des périodes cochées. Le retard du jour ne change pas ; « Fin de la période »
                s&apos;affiche à l&apos;échéance, sans enchaînement automatique.
              </p>
            </fieldset>
          )}

          <div className="flex flex-wrap gap-2">
            {actions.canPause && (
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => run(() => pauseLive(tournamentId), "Chrono en pause.")}
              >
                Pause
              </button>
            )}
            {actions.canResume && (
              <button
                type="button"
                className={primary}
                disabled={pending}
                onClick={() => run(() => resumeLive(tournamentId), "Reprise : la pause s'ajoute au retard du jour.")}
              >
                Reprendre
              </button>
            )}
            {actions.canStop && (
              <button
                type="button"
                className={secondary}
                disabled={pending}
                onClick={() => {
                  if (window.confirm("Terminer le créneau en cours maintenant ?"))
                    run(() => stopLive(tournamentId), "Créneau terminé.");
                }}
              >
                Arrêter
              </button>
            )}
          </div>

          {today !== null && refEntry && (
            <fieldset className="flex flex-col gap-2 border-2 border-primary/40 p-2">
              <legend className="px-1 text-sm font-semibold">
                Retard du jour : {currentMinutes > 0 ? "+" : ""}
                {currentMinutes} min
              </legend>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondary} disabled={pending} onClick={() => bump(5)}>
                  +5 min
                </button>
                <button type="button" className={secondary} disabled={pending} onClick={() => bump(-5)}>
                  −5 min
                </button>
              </div>
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(minutesInput ?? currentMinutes);
                  if (!Number.isInteger(n) || n < -360 || n > 360) {
                    setMessage({ alert: true, text: "Retard : un nombre entier de minutes, de −360 à 360." });
                    return;
                  }
                  saveDelay(n, fromStart);
                }}
              >
                <label className="flex flex-col gap-1 text-sm">
                  Retard (min)
                  <input
                    type="number"
                    inputMode="numeric"
                    min={-360}
                    max={360}
                    step={1}
                    className="min-h-11 w-28 border-2 border-primary/40 bg-paper px-2 text-base"
                    value={minutesInput ?? String(currentMinutes)}
                    onChange={(e) => setMinutesInput(e.target.value)}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1 text-sm">
                  À partir de
                  <select
                    className="min-h-11 max-w-full border-2 border-primary/40 bg-paper px-2 text-base"
                    value={entries.find((x) => Date.parse(x.entry.start) === Date.parse(fromStart))?.entry.start ?? ""}
                    onChange={(e) => setFromInput(e.target.value)}
                  >
                    {entries.map((x) => (
                      <option key={keyOf(x.slot)} value={x.entry.start}>
                        {x.entry.label} (prévu {hhmm.format(new Date(x.entry.start))})
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={secondary} disabled={pending}>
                  Enregistrer le retard
                </button>
              </form>
              <p className="text-xs text-muted">
                Le retard décale le créneau choisi et tous les suivants du jour (horaires, délais de correction).
              </p>
            </fieldset>
          )}

          <WorkshopClosure
            tournamentId={tournamentId}
            workshops={snapshot.workshops.map((w) => ({ id: w.id, label: w.label }))}
            closedIds={live.closedWorkshopIds}
            onDone={refresh}
          />
        </>
      )}

      {live && <ScreenControls tournamentId={tournamentId} slug={props.slug} screen={live.screen} onDone={refresh} />}
    </section>
  );
}

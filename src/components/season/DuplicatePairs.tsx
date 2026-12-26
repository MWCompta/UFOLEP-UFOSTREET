"use client";

import { useEffect, useState, useTransition } from "react";
import { NOTICE } from "@/components/espace/TournamentFlash";
import { Button } from "@/components/ui/Button";
import { SectionTitle } from "@/components/ui/SectionTitle";
import { RefreshError } from "./RefreshError";
import type { ActionFailure } from "@/lib/results/save";
import {
  duplicatePairsSchema,
  personDecisionsSchema,
  type DuplicatePair,
  type Fiche,
  type PersonDecision,
} from "@/lib/season/schemas";
import { readErrorMessage } from "@/lib/season/access";
import { createBrowserSupabase } from "@/lib/supabase/browser";

type Result = { ok: true } | ActionFailure;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  /** `refreshError` : relecture en erreur après une décision ; les dernières listes restent. */
  | { kind: "ready"; pairs: DuplicatePair[]; decisions: PersonDecision[]; refreshError?: string };

const LOAD_ERROR = "Les personnes en double possible ne peuvent pas être chargées pour le moment. Réessayez plus tard.";
/** Plafond de la base (`season_duplicate_candidates`). */
const MAX_PAIRS = 200;

const day = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const frDate = (ymd: string) => day.format(new Date(`${ymd}T00:00:00Z`));
const decidedAt = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Europe/Paris" });

/**
 * « Personnes en double possible » (spec module 6c § 6.4) : paires de fiches proches, décision
 * humaine (« C'est la même personne » / « Personnes différentes »), liste « Décisions prises » avec
 * annulation. Les fiches ne sont jamais modifiées.
 */
export function DuplicatePairs({
  seasonId,
  committeeId,
  decidePersonPair,
  undoPersonPair,
  onChanged,
}: {
  seasonId: string;
  committeeId: string | null;
  decidePersonPair: (a: string, b: string, same: boolean) => Promise<Result>;
  undoPersonPair: (a: string, b: string) => Promise<Result>;
  /** Après une décision ou une annulation (totaux de fidélisation à relire). */
  onChanged: () => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [pending, startTransition] = useTransition();
  /** Paires décidées ou annulées, masquées jusqu'à la relecture des listes. */
  const [settled, setSettled] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      let next: State;
      try {
        const supabase = createBrowserSupabase();
        const args = { p_season_id: seasonId, p_committee_id: committeeId };
        const [pairsRes, decisionsRes] = await Promise.all([
          supabase.rpc("season_duplicate_candidates", args),
          supabase.rpc("season_person_decisions", args),
        ]);
        const error = pairsRes.error ?? decisionsRes.error;
        if (error) {
          console.error("personnes en double", error.message);
          next = { kind: "error", message: readErrorMessage(error, LOAD_ERROR) };
        } else {
          const pairs = duplicatePairsSchema.safeParse(pairsRes.data);
          const decisions = personDecisionsSchema.safeParse(decisionsRes.data);
          if (pairs.success && decisions.success)
            next = { kind: "ready", pairs: pairs.data, decisions: decisions.data };
          else {
            console.error("personnes en double : forme invalide");
            next = { kind: "error", message: LOAD_ERROR };
          }
        }
      } catch (error) {
        console.error("personnes en double", error);
        next = { kind: "error", message: LOAD_ERROR };
      }
      if (!live) return;
      if (next.kind === "ready") setSettled([]);
      setState((prev) =>
        next.kind === "error" && prev.kind === "ready" ? { ...prev, refreshError: next.message } : next,
      );
    })();
    return () => {
      live = false;
    };
  }, [seasonId, committeeId, attempt]);

  const run = (key: string, action: () => Promise<Result>, done: string) =>
    startTransition(async () => {
      setMessage(null);
      setSettled((keys) => [...keys, key]);
      const r = await action();
      if (!r.ok) {
        setSettled((keys) => keys.filter((k) => k !== key));
        setMessage({ text: r.message, error: true });
        return;
      }
      setMessage({ text: done, error: false });
      setAttempt((n) => n + 1);
      onChanged();
    });

  return (
    <section aria-labelledby="saison-doublons" className="panel flex min-w-0 flex-col gap-5 p-5">
      <SectionTitle id="saison-doublons">Personnes en double possible</SectionTitle>
      <p className="text-sm">
        Fiches proches (une ou deux lettres d&apos;écart, ou date de naissance presque identique) dans deux tournois
        différents. Les fiches ne sont jamais modifiées : la décision dit seulement si elles comptent pour une même
        personne.
      </p>
      {message && (
        <p role={message.error ? "alert" : "status"} className={message.error ? NOTICE.alert : NOTICE.ok}>
          {message.text}
        </p>
      )}
      {state.kind === "loading" ? (
        <p role="status" className="border-2 border-dashed border-primary bg-background px-4 py-3 text-sm">
          Chargement des personnes en double possible…
        </p>
      ) : state.kind === "error" ? (
        <div role="alert" className="flex flex-col items-start gap-2 border-2 border-l-8 border-accent bg-background p-4">
          <p>{state.message}</p>
          <Button
            type="button"
            variant="neutral"
            onClick={() => {
              setState({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            Réessayer
          </Button>
        </div>
      ) : (
        <ReadyLists
          state={state}
          settled={settled}
          pending={pending}
          onRetry={() => {
            setState((prev) => (prev.kind === "ready" ? { ...prev, refreshError: undefined } : prev));
            setAttempt((n) => n + 1);
          }}
          onDecide={(p, same) =>
            run(
              `pair:${p.a.playerId}|${p.b.playerId}`,
              () => decidePersonPair(p.a.playerId, p.b.playerId, same),
              same ? "Décision enregistrée : même personne." : "Décision enregistrée : personnes différentes.",
            )
          }
          onUndo={(d) =>
            run(
              `decision:${d.a.playerId}|${d.b.playerId}`,
              () => undoPersonPair(d.a.playerId, d.b.playerId),
              "Décision annulée.",
            )
          }
        />
      )}
    </section>
  );
}

/** Identifiant du bloc des deux fiches (décrit les boutons de la paire). */
const fichesId = (kind: "pair" | "decision", x: { a: Fiche; b: Fiche }) =>
  `${kind}-fiches-${x.a.playerId}-${x.b.playerId}`;

/** Paires et décisions lues ; celles qui viennent d'être tranchées sont masquées jusqu'à la relecture. */
export function ReadyLists({
  state,
  settled,
  pending,
  onRetry,
  onDecide,
  onUndo,
}: {
  state: Extract<State, { kind: "ready" }>;
  settled: string[];
  pending: boolean;
  onRetry: () => void;
  onDecide: (p: DuplicatePair, same: boolean) => void;
  onUndo: (d: PersonDecision) => void;
}) {
  const pairs = state.pairs.filter((p) => !settled.includes(`pair:${p.a.playerId}|${p.b.playerId}`));
  const decisions = state.decisions.filter((d) => !settled.includes(`decision:${d.a.playerId}|${d.b.playerId}`));
  return (
    <>
      {state.refreshError && <RefreshError message={state.refreshError} onRetry={onRetry} />}
      {pairs.length === 0 ? (
        <p className="text-muted">Aucune personne en double possible.</p>
      ) : (
        <>
          {pairs.length >= MAX_PAIRS && (
            <p className="text-sm">
              Les {MAX_PAIRS} premières paires sont affichées : décidez-en quelques-unes pour voir les suivantes.
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {pairs.map((p) => (
              <li
                key={`${p.a.playerId}|${p.b.playerId}`}
                className="flex min-w-0 flex-col gap-3 border-2 border-primary bg-paper p-4"
              >
                <FichePair id={fichesId("pair", p)} a={p.a} b={p.b} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={pending}
                    aria-describedby={fichesId("pair", p)}
                    onClick={() => onDecide(p, true)}
                  >
                    C&apos;est la même personne
                  </Button>
                  <Button
                    type="button"
                    variant="neutral"
                    disabled={pending}
                    aria-describedby={fichesId("pair", p)}
                    onClick={() => onDecide(p, false)}
                  >
                    Personnes différentes
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="font-heading text-2xl leading-none tracking-wide">Décisions prises</h3>
      {decisions.length === 0 ? (
        <p className="text-muted">Aucune décision prise.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {decisions.map((d) => (
            <li
              key={`${d.a.playerId}|${d.b.playerId}`}
              className="flex min-w-0 flex-col gap-3 border-2 border-l-8 border-primary border-l-secondary bg-background p-4"
            >
              <p className="font-heading text-xl leading-none tracking-wide">
                {d.same ? "Même personne" : "Personnes différentes"}
                {d.decidedAt && ` · décidé le ${decidedAt.format(new Date(d.decidedAt))}`}
              </p>
              <FichePair id={fichesId("decision", d)} a={d.a} b={d.b} />
              <Button
                type="button"
                variant="neutral"
                className="self-start"
                disabled={pending}
                aria-describedby={fichesId("decision", d)}
                onClick={() => onUndo(d)}
              >
                Annuler la décision
              </Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FichePair({ id, a, b }: { id: string; a: Fiche; b: Fiche }) {
  return (
    <div id={id} className="grid min-w-0 gap-2 sm:grid-cols-2">
      <FicheCard fiche={a} />
      <FicheCard fiche={b} />
    </div>
  );
}

function FicheCard({ fiche }: { fiche: Fiche }) {
  return (
    <div className="flex min-w-0 flex-col border-2 border-primary bg-background p-3 text-sm">
      <span className="font-heading text-xl leading-tight tracking-wide break-words">
        {fiche.firstName} {fiche.lastName}
      </span>
      <span>Né·e le {frDate(fiche.birthDate)}</span>
      <span className="break-words text-muted">
        {fiche.tournament} · {frDate(fiche.startsOn)}
      </span>
    </div>
  );
}

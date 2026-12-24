"use client";

import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { rpcErrorCode } from "@/lib/access-requests/errors";
import type { ActionFailure } from "@/lib/results/save";
import {
  duplicatePairsSchema,
  personDecisionsSchema,
  type DuplicatePair,
  type Fiche,
  type PersonDecision,
} from "@/lib/season/schemas";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

type Result = { ok: true } | ActionFailure;

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; pairs: DuplicatePair[]; decisions: PersonDecision[] };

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
          const code = rpcErrorCode(error);
          next = { kind: "error", message: code ? tournamentErrorMessage(code) : LOAD_ERROR };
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
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [seasonId, committeeId, attempt]);

  const run = (action: () => Promise<Result>, done: string) =>
    startTransition(async () => {
      setMessage(null);
      const r = await action();
      if (!r.ok) {
        setMessage({ text: r.message, error: true });
        return;
      }
      setMessage({ text: done, error: false });
      setAttempt((n) => n + 1);
      onChanged();
    });

  return (
    <section aria-labelledby="saison-doublons" className="flex min-w-0 flex-col gap-4">
      <h2 id="saison-doublons" className="font-heading text-3xl">
        Personnes en double possible
      </h2>
      <p className="text-sm">
        Fiches proches (une ou deux lettres d&apos;écart, ou date de naissance presque identique) dans deux tournois
        différents. Les fiches ne sont jamais modifiées : la décision dit seulement si elles comptent pour une même
        personne.
      </p>
      {message && (
        <p role={message.error ? "alert" : "status"} className="text-sm">
          {message.text}
        </p>
      )}
      {state.kind === "loading" ? (
        <p role="status" className="text-muted">
          Chargement des personnes en double possible…
        </p>
      ) : state.kind === "error" ? (
        <div role="alert" className="flex flex-col items-start gap-2 rounded border border-primary p-3">
          <p>{state.message}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setState({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          >
            Réessayer
          </Button>
        </div>
      ) : (
        <>
          {state.pairs.length === 0 ? (
            <p className="text-muted">Aucune personne en double possible.</p>
          ) : (
            <>
              {state.pairs.length >= MAX_PAIRS && (
                <p className="text-sm">
                  Les {MAX_PAIRS} premières paires sont affichées : décidez-en quelques-unes pour voir les suivantes.
                </p>
              )}
              <ul className="flex flex-col gap-3">
                {state.pairs.map((p) => (
                  <li
                    key={`${p.a.playerId}|${p.b.playerId}`}
                    className="flex min-w-0 flex-col gap-3 rounded border border-muted bg-surface p-3"
                  >
                    <FichePair a={p.a} b={p.b} />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => decidePersonPair(p.a.playerId, p.b.playerId, true),
                            "Décision enregistrée : même personne.",
                          )
                        }
                      >
                        C&apos;est la même personne
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={pending}
                        onClick={() =>
                          run(
                            () => decidePersonPair(p.a.playerId, p.b.playerId, false),
                            "Décision enregistrée : personnes différentes.",
                          )
                        }
                      >
                        Personnes différentes
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <h3 className="font-heading text-2xl">Décisions prises</h3>
          {state.decisions.length === 0 ? (
            <p className="text-muted">Aucune décision prise.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {state.decisions.map((d) => (
                <li
                  key={`${d.a.playerId}|${d.b.playerId}`}
                  className="flex min-w-0 flex-col gap-3 rounded border border-muted p-3"
                >
                  <p className="text-sm font-semibold">
                    {d.same ? "Même personne" : "Personnes différentes"}
                    {d.decidedAt && ` · décidé le ${decidedAt.format(new Date(d.decidedAt))}`}
                  </p>
                  <FichePair a={d.a} b={d.b} />
                  <Button
                    type="button"
                    variant="secondary"
                    className="self-start"
                    disabled={pending}
                    onClick={() => run(() => undoPersonPair(d.a.playerId, d.b.playerId), "Décision annulée.")}
                  >
                    Annuler la décision
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function FichePair({ a, b }: { a: Fiche; b: Fiche }) {
  return (
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      <FicheCard fiche={a} />
      <FicheCard fiche={b} />
    </div>
  );
}

function FicheCard({ fiche }: { fiche: Fiche }) {
  return (
    <div className="flex min-w-0 flex-col text-sm">
      <span className="font-semibold break-words">
        {fiche.firstName} {fiche.lastName}
      </span>
      <span>Né·e le {frDate(fiche.birthDate)}</span>
      <span className="break-words text-muted">
        {fiche.tournament} · {frDate(fiche.startsOn)}
      </span>
    </div>
  );
}

"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { z } from "zod";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { RowDecoration } from "@/components/gamification/RowDecoration";
import { CollectiveSection } from "@/components/gamification/TournamentChallenges";
import { useGamification } from "@/components/gamification/useGamification";
import { RankingTable } from "@/components/results/RankingTable";
import { Button } from "@/components/ui/Button";
import type { FinalsFormat } from "@/domain/tournament/finals";
import { readClosureInput } from "@/lib/closure/fetch";
import {
  publicResultsView,
  type PublicCategory,
  type PublicFinalTable,
  type PublicMatch,
  type PublicPodium,
  type PublicResultsView,
} from "@/lib/closure/public-view";
import { buildClosure, type ClosureInput } from "@/lib/closure/results";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { NOTICE } from "@/components/ui/Notice";

const qualifiedSchema = z.array(z.object({ categoryId: z.string(), teamName: z.string() }));

type State =
  | { kind: "loading" }
  | { kind: "error"; reason: "no_schedule" | "read_error" }
  | {
      kind: "ready";
      view: PublicResultsView;
      /** Lectures de la clôture, réemployées pour l'avancement des défis. */
      input: ClosureInput;
    };

/**
 * Résultats publics d'un tournoi terminé (spec module 6a § 5.1) : lus et calculés dans le navigateur
 * (limite CPU des Workers) ; podiums, onglets « Classement final » / « Tous les scores », qualifiées
 * confirmées. Aucune donnée de joueur·se. Trophées, badges et défis du tournoi (module 8), lus une fois
 * ici, à partir des résultats déjà lus pour la clôture (aucune relecture périodique d'un tournoi terminé).
 */
export function PublicResults({
  slug,
  finalsFormat,
  categories,
}: {
  slug: string;
  finalsFormat: FinalsFormat;
  /** Catégories du tournoi, dans l'ordre (`sort_order`). */
  categories: PublicCategory[];
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const input = state.kind === "ready" ? state.input : null;
  // Déroulé réduit à ce que la clôture a lu : les états des défis sont ceux enregistrés.
  const live = useMemo(() => (input?.live ? { launched: [], ...input.live } : null), [input]);
  const gamification = useGamification(slug, { results: input?.results ?? null, live });

  useEffect(() => {
    let live = true;
    (async () => {
      let next: State;
      try {
        const supabase = createBrowserSupabase();
        const [fetched, qualRes] = await Promise.all([
          readClosureInput(supabase, slug, finalsFormat, { closed: true }),
          supabase.rpc("public_national_qualifications", { p_slug: slug }),
        ]);
        const qualified = qualifiedSchema.safeParse(qualRes.data);
        if (!fetched.ok) next = { kind: "error", reason: fetched.reason };
        else if (qualRes.error || !qualified.success) {
          console.error("public_national_qualifications", qualRes.error?.message ?? "forme invalide");
          next = { kind: "error", reason: "read_error" };
        } else {
          const view = publicResultsView(buildClosure(fetched.input), qualified.data, categories);
          next = { kind: "ready", view, input: fetched.input };
        }
      } catch (error) {
        console.error("PublicResults", error);
        next = { kind: "error", reason: "read_error" };
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [slug, finalsFormat, categories, attempt]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="text-muted">
        Chargement des résultats…
      </p>
    );
  }
  if (state.kind === "error") {
    return state.reason === "no_schedule" ? (
      <p role="status" className={NOTICE.info}>
        Aucun résultat publié pour ce tournoi.
      </p>
    ) : (
      <div role="alert" className="flex flex-col items-start gap-2 rounded border border-primary p-3">
        <p>Les résultats ne peuvent pas être chargés pour le moment. Réessayez plus tard.</p>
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
    );
  }

  const { view } = state;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section aria-labelledby="podiums" className="flex flex-col gap-3">
        <h2 id="podiums" className="text-3xl">
          Podiums
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {view.podiums.map((p) => (
            <Podium key={p.unitId} podium={p} />
          ))}
        </div>
      </section>

      {view.qualified.length > 0 && (
        <section aria-labelledby="qualified" className="flex flex-col gap-2">
          <h2 id="qualified" className="text-3xl">
            Qualifiées pour la finale nationale
          </h2>
          <ul className="flex flex-col gap-1">
            {view.qualified.map((q) => (
              <li key={q.categoryId} className="break-words">
                <span className="font-semibold">{q.categoryLabel} :</span> {q.teamName}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ResultsTabs view={view} decorate={(teamId) => <RowDecoration teamId={teamId} {...gamification} />} />

      <CollectiveSection state={gamification.state} data={gamification.data} />
    </div>
  );
}

function Incomplete() {
  return (
    <p className="self-start rounded border border-primary px-2 py-0.5 text-sm font-semibold">Résultats incomplets</p>
  );
}

function Podium({ podium }: { podium: PublicPodium }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="border-b-4 border-secondary pb-1 text-2xl break-words">{podium.label}</h3>
      {podium.incomplete && <Incomplete />}
      {podium.rows.length === 0 ? (
        <p className="text-muted">Aucun résultat.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {podium.rows.map((r, i) => (
            <li
              key={i}
              className={`flex items-baseline gap-3 rounded px-3 py-2 ${
                r.place === 1 ? "bg-primary text-on-primary" : "border-2 border-text"
              }`}
            >
              <span className="shrink-0 font-heading text-xl whitespace-nowrap">{r.placeLabel}</span>
              <span className="min-w-0 flex-1 font-semibold break-words">
                {r.number !== null && `n° ${r.number} `}
                {r.name}
                {r.category && <CategoryBadge {...r.category} />}
              </span>
              {r.points !== null && <span className="shrink-0 tabular-nums">{r.points} pts</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const TABS = [
  { id: "final", label: "Classement final" },
  { id: "scores", label: "Tous les scores" },
] as const;

function ResultsTabs({
  view,
  decorate,
}: {
  view: PublicResultsView;
  decorate: (teamId: string) => ReactNode;
}) {
  const [active, setActive] = useState<(typeof TABS)[number]["id"]>("final");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();

  const onKey = (e: KeyboardEvent, i: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowLeft" ? (i + 1) % TABS.length : null;
    if (next === null) return;
    e.preventDefault();
    setActive(TABS[next].id);
    tabs.current[next]?.focus();
  };

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div role="tablist" aria-label="Résultats" className="flex flex-wrap gap-2">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${t.id}`}
            aria-selected={active === t.id}
            aria-controls={`${base}-panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`min-h-11 border-2 border-primary px-3.5 pt-2 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              active === t.id ? "bg-primary text-secondary" : "bg-background text-text"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${base}-panel-${active}`}
        aria-labelledby={`${base}-tab-${active}`}
        className="flex min-w-0 flex-col gap-6"
      >
        {active === "final" ? (
          view.tabs.final.map((t) => <FinalTable key={t.unitId} table={t} decorate={decorate} />)
        ) : view.tabs.scores.length === 0 ? (
          <p className="text-muted">Aucune rencontre jouée.</p>
        ) : (
          view.tabs.scores.map((s, i) => (
            <div key={i} className="flex flex-col gap-2">
              <h3 className="text-2xl break-words">{s.title}</h3>
              <ul className="flex flex-col gap-2">
                {s.matches.map((m, j) => (
                  <MatchItem key={j} match={m} />
                ))}
              </ul>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function FinalTable({ table, decorate }: { table: PublicFinalTable; decorate: (teamId: string) => ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 className="text-2xl break-words">{table.label}</h3>
      {table.incomplete && <Incomplete />}
      <RankingTable
        rows={table.rows}
        caption={table.label}
        final={table.final}
        empty="Aucune équipe classée."
        decorate={decorate}
      />
    </div>
  );
}

function MatchItem({ match }: { match: PublicMatch }) {
  const meta = [match.label, match.group, match.workshop].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-col gap-1 rounded border border-muted p-2">
      {meta && <p className="text-sm text-muted break-words">{meta}</p>}
      <ul className="flex flex-col">
        {match.teams.map((t, i) => (
          <li key={i} className={`flex items-baseline gap-2 ${t.winner ? "font-semibold" : ""}`}>
            <span className="min-w-0 flex-1 break-words">
              {t.name}
              {t.forfeit && (
                <span className="ml-2 rounded border border-muted px-1.5 text-xs font-semibold uppercase">
                  forfait
                </span>
              )}
            </span>
            <span className="shrink-0 font-heading text-lg tabular-nums">{t.score ?? "–"}</span>
          </li>
        ))}
      </ul>
      {match.note && <p className="text-sm text-muted">{match.note}</p>}
    </li>
  );
}

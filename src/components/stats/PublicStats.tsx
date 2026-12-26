"use client";

import { createElement, useEffect, useId, useRef, useState, type HTMLAttributes } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import { fetchSportStats } from "@/lib/stats/fetch";
import {
  publicStatsResult,
  type PublicStatsResult,
  type PublicParticipationView,
  type PublicStatsCategory,
  type PublicStatsTeam,
  type PublicStatsView,
  type PublicWorkshop,
} from "@/lib/stats/public-view";
import { createBrowserSupabase } from "@/lib/supabase/browser";
import { BarChart } from "./BarChart";
import { RadarChart } from "./RadarChart";
import { RankLineChart } from "./RankLineChart";
import { NOTICE } from "@/components/espace/TournamentFlash";

type State = { kind: "loading" } | PublicStatsResult;

const decimal = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
const percent = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)} %`);
const orDash = (n: number | null) => (n === null ? "—" : decimal(n));

/**
 * Statistiques publiques d'un tournoi (spec module 6b § 6.6) : lues et calculées dans le navigateur
 * (limite CPU des Workers) ; radar par équipe avec comparaison dans le même groupe, évolution du rang,
 * faits marquants, ateliers et participation agrégée (masquée sous 10 participant·es).
 */
export function PublicStats({
  slug,
  closed,
  categories,
}: {
  slug: string;
  /** Tournoi terminé ou archivé : calcul à `CLOSED_NOW`. */
  closed: boolean;
  /** Catégories du tournoi, dans l'ordre (`sort_order`). */
  categories: PublicStatsCategory[];
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Catégories lues par valeur : une nouvelle copie identique ne relance pas les lectures.
  const categoriesRef = useRef(categories);
  const categoriesKey = JSON.stringify(categories);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  useEffect(() => {
    let live = true;
    (async () => {
      let next: State;
      try {
        const supabase = createBrowserSupabase();
        const [fetched, partRes] = await Promise.all([
          fetchSportStats(supabase, slug, { closed }),
          // Un échec de la participation ne fait que masquer sa section.
          Promise.resolve(supabase.rpc("public_participation_stats", { p_slug: slug })).catch((error: unknown) => ({
            data: null,
            error: { message: String(error) },
          })),
        ]);
        next = publicStatsResult(fetched, partRes, categoriesRef.current);
      } catch (error) {
        console.error("PublicStats", error);
        next = { kind: "error", reason: "read_error", participation: null };
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [slug, closed, categoriesKey, attempt]);

  if (state.kind === "loading") {
    return (
      <p role="status" className="text-muted">
        Chargement des statistiques…
      </p>
    );
  }
  if (state.kind === "error") {
    return (
      <PublicStatsUnavailable
        reason={state.reason}
        participation={state.participation}
        onRetry={() => {
          setState({ kind: "loading" });
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  const { view } = state;
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <TeamRadar view={view} />
      <RankSection view={view} />
      <HighlightsSection view={view} />
      <WorkshopsSection workshops={view.workshops} />
      {view.participation && <ParticipationSection participation={view.participation} />}
    </div>
  );
}

/** Statistiques sportives indisponibles : message, puis la participation si elle est publique. */
export function PublicStatsUnavailable({
  reason,
  participation,
  onRetry,
}: {
  reason: "no_schedule" | "read_error";
  participation: PublicParticipationView | null;
  onRetry?: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-8">
      {reason === "no_schedule" ? (
        <p role="status" className={NOTICE.info}>
          Aucun résultat publié pour ce tournoi.
        </p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-2 rounded border border-primary p-3">
          <p>Les statistiques ne peuvent pas être chargées pour le moment. Réessayez plus tard.</p>
          <Button type="button" variant="secondary" onClick={onRetry}>
            Réessayer
          </Button>
        </div>
      )}
      {participation && <ParticipationSection participation={participation} />}
    </div>
  );
}

/** Niveau de titre d'une section : 2 sur la page publique, 3 sous « Sport » dans l'onglet du chargé. */
export type HeadingLevel = 2 | 3;

function Heading({ level, ...props }: { level: number } & HTMLAttributes<HTMLHeadingElement>) {
  return createElement(`h${level}`, props);
}

const selectClass = `${inputClass} min-w-0`;

/** Options du sélecteur, regroupées par groupe (l'ordre de `teams` est déjà groupe puis rang). */
function TeamOptions({ teams }: { teams: PublicStatsTeam[] }) {
  const groups: { id: string; label: string; teams: PublicStatsTeam[] }[] = [];
  for (const t of teams) {
    const last = groups.at(-1);
    if (last && last.id === t.groupId) last.teams.push(t);
    else groups.push({ id: t.groupId, label: t.groupLabel, teams: [t] });
  }
  return groups.map((g) => (
    <optgroup key={g.id} label={g.label}>
      {g.teams.map((t) => (
        <option key={t.teamId} value={t.teamId}>
          {t.rank}. {t.name}
        </option>
      ))}
    </optgroup>
  ));
}

export function TeamRadar({ view, level = 2 }: { view: PublicStatsView; level?: HeadingLevel }) {
  const id = useId();
  const [teamId, setTeamId] = useState(view.teams[0]?.teamId ?? "");
  const [compareId, setCompareId] = useState("");
  const team = view.teams.find((t) => t.teamId === teamId);
  const options = (view.compareWith[teamId] ?? []).map((tid) => view.teams.find((t) => t.teamId === tid)!);
  const compare = options.find((t) => t.teamId === compareId);

  return (
    <section aria-labelledby={`${id}-title`} className="flex min-w-0 flex-col gap-3">
      <Heading level={level} id={`${id}-title`} className="text-3xl">
        Radar par équipe
      </Heading>
      {!team ? (
        <p className="text-muted">Aucune équipe classée.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-team`} className="font-heading text-lg leading-tight tracking-wide">
                Équipe
              </label>
              <select
                id={`${id}-team`}
                value={teamId}
                onChange={(e) => {
                  setTeamId(e.target.value);
                  setCompareId("");
                }}
                className={selectClass}
              >
                <TeamOptions teams={view.teams} />
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-compare`} className="font-heading text-lg leading-tight tracking-wide">
                Comparer avec (même groupe)
              </label>
              <select
                id={`${id}-compare`}
                value={compareId}
                onChange={(e) => setCompareId(e.target.value)}
                disabled={options.length === 0}
                className={selectClass}
              >
                <option value="">Aucune comparaison</option>
                {options.map((t) => (
                  <option key={t.teamId} value={t.teamId}>
                    {t.rank}. {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {team.radar.length === 0 ? (
            <p className="text-muted">Aucune famille d&apos;ateliers au planning.</p>
          ) : (
            <RadarChart
              title={compare ? `Radar — ${team.name} et ${compare.name}` : `Radar — ${team.name}`}
              label={team.name}
              axes={team.radar}
              compare={compare?.radar}
              compareLabel={compare?.name}
            />
          )}
          <TeamFigures team={team} level={level} />
        </>
      )}
    </section>
  );
}

function TeamFigures({ team, level }: { team: PublicStatsTeam; level: HeadingLevel }) {
  const rows: [string, string][] = [
    ["Groupe", team.groupLabel],
    ["Rang", String(team.rank)],
    ["Points", decimal(team.points)],
    ["Victoires / nuls / défaites", `${team.wins} / ${team.draws} / ${team.losses}`],
    ["Marqués / encaissés", `${team.goalsFor} / ${team.goalsAgainst}`],
    ["Plus large victoire", team.biggestWin === null ? "—" : `${team.biggestWin} d'écart`],
    ["Plus longue série de victoires", String(team.longestWinStreak)],
    ["Points en rupture", decimal(team.ruptures)],
    ["Points 11 Story", decimal(team.story)],
    ...team.familyPoints.map((f): [string, string] => [`Points — ${f.label}`, decimal(f.points)]),
  ];
  if (team.finalsPath) rows.push(["Phase finale", team.finalsPath]);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Heading level={level + 1} className="text-2xl break-words">
        {team.name}
        {team.category && <CategoryBadge {...team.category} />}
      </Heading>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 text-sm sm:text-base">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="border-b border-muted/30 py-1 break-words">{k}</dt>
            <dd className="border-b border-muted/30 py-1 text-right break-words tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function RankSection({ view, level = 2 }: { view: PublicStatsView; level?: HeadingLevel }) {
  return (
    <section aria-labelledby="rank-evolution" className="flex min-w-0 flex-col gap-3">
      <Heading level={level} id="rank-evolution" className="text-3xl">
        Évolution du rang
      </Heading>
      {view.rankEvolution.map((g) => (
        <div key={g.groupId} className="flex min-w-0 flex-col gap-2">
          {view.rankEvolution.length > 1 && (
            <Heading level={level + 1} className="text-2xl break-words">
              {g.label}
            </Heading>
          )}
          {g.rounds.length === 0 || g.series.length === 0 ? (
            <p className="text-muted">Aucun tour joué.</p>
          ) : (
            <RankLineChart title={`Évolution du rang — ${g.label}`} rounds={g.rounds} series={g.series} />
          )}
        </div>
      ))}
    </section>
  );
}

export function HighlightsSection({ view, level = 2 }: { view: PublicStatsView; level?: HeadingLevel }) {
  return (
    <section aria-labelledby="highlights" className="flex min-w-0 flex-col gap-3">
      <Heading level={level} id="highlights" className="text-3xl">
        Faits marquants
      </Heading>
      <div className="grid gap-4 sm:grid-cols-2">
        {view.highlights.map((h) => (
          <div key={h.groupId} className="flex min-w-0 flex-col gap-1">
            <Heading level={level + 1} className="border-b-4 border-secondary pb-1 text-2xl break-words">
              {h.label}
            </Heading>
            {!h.bestAttack && !h.bestDefense && !h.biggestWin ? (
              <p className="text-muted">Aucune rencontre à score jouée.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {h.bestAttack && (
                  <li className="break-words">
                    <span className="font-semibold">Meilleure attaque :</span> {h.bestAttack.team} (
                    {h.bestAttack.goalsFor} marqués)
                  </li>
                )}
                {h.bestDefense && (
                  <li className="break-words">
                    <span className="font-semibold">Meilleure défense :</span> {h.bestDefense.team} (
                    {h.bestDefense.goalsAgainst} encaissés)
                  </li>
                )}
                {h.biggestWin && (
                  <li className="break-words">
                    <span className="font-semibold">Plus large victoire :</span> {h.biggestWin.winner} contre{" "}
                    {h.biggestWin.loser}, {h.biggestWin.gap} d&apos;écart
                    {h.biggestWin.workshop && ` (${h.biggestWin.workshop})`}
                  </li>
                )}
              </ul>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

export function WorkshopsSection({ workshops, level = 2 }: { workshops: PublicWorkshop[]; level?: HeadingLevel }) {
  const closest = workshops.find((w) => w.closest);
  const th = "px-1.5 py-2 font-semibold whitespace-nowrap text-right";
  const td = "px-1.5 py-2 tabular-nums whitespace-nowrap text-right";
  return (
    <section aria-labelledby="workshops" className="flex min-w-0 flex-col gap-3">
      <Heading level={level} id="workshops" className="text-3xl">
        Ateliers
      </Heading>
      {closest && (
        <p className="break-words">
          <span className="font-semibold">Atelier le plus disputé :</span> {closest.label} (écart moyen{" "}
          {orDash(closest.averageGap)})
        </p>
      )}
      {workshops.length === 0 ? (
        <p className="text-muted">Aucun atelier.</p>
      ) : (
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-sm sm:text-base">
            <caption className="sr-only">Chiffres par atelier</caption>
            <thead>
              <tr className="border-b-2 border-text">
                <th scope="col" className={`${th} w-full text-left`}>
                  Atelier
                </th>
                <th scope="col" className={th}>
                  <abbr title="Rencontres jouées">Jouées</abbr>
                </th>
                <th scope="col" className={th}>
                  Score moyen
                </th>
                <th scope="col" className={th}>
                  Nuls
                </th>
                <th scope="col" className={th}>
                  Réussite
                </th>
                <th scope="col" className={th}>
                  Écart moyen
                </th>
              </tr>
            </thead>
            <tbody>
              {workshops.map((w) => (
                <tr key={w.workshopId} className="border-b border-muted/30">
                  <th scope="row" className="px-1.5 py-2 text-left font-normal break-words">
                    <span className="font-semibold">{w.label}</span>
                    {w.familyLabel && <span className="block text-xs text-muted">{w.familyLabel}</span>}
                  </th>
                  <td className={td}>{w.played}</td>
                  <td className={td}>{orDash(w.averageScore)}</td>
                  <td className={td}>{percent(w.drawShare)}</td>
                  <td className={td}>{percent(w.successRate)}</td>
                  <td className={td}>{orDash(w.averageGap)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ParticipationSection({ participation: p }: { participation: PublicParticipationView }) {
  const figures: [string, string][] = [
    ["Équipes", String(p.teams)],
    ["Joueur·ses", String(p.players)],
    ["Âge moyen", p.averageAge === null ? "—" : `${decimal(p.averageAge)} ans`],
    ["Filles", String(p.girls)],
    ["Garçons", String(p.boys)],
    ["Communes représentées", String(p.cities)],
  ];
  return (
    <section aria-labelledby="participation" className="flex min-w-0 flex-col gap-3">
      <h2 id="participation" className="text-3xl">
        Participation
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {figures.map(([k, v]) => (
          <div key={k} className="flex min-w-0 flex-col rounded border border-muted p-2">
            <dt className="text-sm text-muted">{k}</dt>
            <dd className="font-heading text-3xl leading-tight tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {p.byCategory.length > 0 && (
        <BarChart
          title="Joueur·ses par catégorie"
          bars={p.byCategory.map((c) => ({
            label: `${c.label} (${c.teams} équipe${c.teams > 1 ? "s" : ""})`,
            value: c.players,
          }))}
        />
      )}
    </section>
  );
}

"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useFinals } from "@/components/finals/useFinals";
import { RowDecoration } from "@/components/gamification/RowDecoration";
import { useGamification } from "@/components/gamification/useGamification";
import { useLive } from "@/components/live/LiveProvider";
import {
  computeStandings,
  REST_POINTS,
  type StandingRow,
  type StandingsSnapshot,
  type TieBreaker,
} from "@/domain/ranking/standings";
import { finalsState, placeLabel } from "@/lib/finals/views";
import { shiftStandingsSnapshot } from "@/lib/results/public-standings";
import {
  groupStandingsView,
  standingsGroups,
  type StandingsGroup,
} from "@/lib/results/standings-tables";
import { RankingTable } from "./RankingTable";
import { useLiveResults } from "./useLiveResults";

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });

/**
 * Classement public en direct (spec § 6.5, § 5.3 des rencontres entre catégories) : onglets par
 * groupe de rencontre (la catégorie pour un groupe seul ; « Mixte + Féminine » pour un groupe fusionné,
 * avec un badge de catégorie par ligne et des puces qui filtrent sur une catégorie), calcul dans
 * le navigateur à chaque lecture de `public_results` et de `public_live` (toutes
 * les 10 s, sans temps réel ; le déroulé vient du `LiveProvider` de la page) : fins de tours décalées du retard du jour (repos),
 * ateliers fermés neutralisés, heure du serveur. Colonnes : rang, équipe, points,
 * jouées, V-N-D, différence ; aucune donnée de joueur·se.
 */
export function LiveStandings({ slug, snapshot }: { slug: string; snapshot: StandingsSnapshot }) {
  const { results, stale: resultsStale, refreshedAt } = useLiveResults(slug);
  const finals = useFinals(slug);
  const feed = useLive();
  const { live, offsetMs } = feed;
  const gamification = useGamification(slug, { results, live });
  const decorate = (teamId: string) => <RowDecoration teamId={teamId} {...gamification} />;
  // Déroulé illisible : le classement s'affiche quand même, sans retard ni fermeture.
  const liveRead = live !== null || feed.stale;
  const stale = resultsStale || feed.stale;
  const categories = snapshot.categories;
  const groups = useMemo(() => standingsGroups(categories), [categories]);
  const [active, setActive] = useState(groups[0]?.id ?? "");
  // Filtre par catégorie dans un groupe fusionné (null : tout le groupe) ; remis à zéro en changeant d'onglet.
  const [filter, setFilter] = useState<string | null>(null);
  const show = (groupId: string) => {
    setActive(groupId);
    setFilter(null);
  };
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();

  const standings = useMemo(() => {
    if (!results || !refreshedAt || !liveRead) return null;
    return computeStandings({
      snapshot: live ? shiftStandingsSnapshot(snapshot, live.delays) : snapshot,
      results: results.results,
      story: results.story,
      teamStatus: results.teamStatus,
      forfeitSince: results.forfeitSince,
      draws: results.draws,
      classicWorkshopIds: results.classicWorkshopIds,
      tieBreakers: results.tieBreakers,
      bonus: results.bonus,
      closedWorkshopIds: live?.closedWorkshopIds,
      restPoints: REST_POINTS,
      // Heure du serveur à la lecture des résultats (horloge locale corrigée de l'écart).
      now: new Date(refreshedAt.getTime() + offsetMs),
    });
  }, [snapshot, results, refreshedAt, live, liveRead, offsetMs]);

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = groups.length;
    const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : null;
    if (next === null) return;
    e.preventDefault();
    show(groups[next].id);
    tabs.current[next]?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {refreshedAt ? (
        <p className="text-sm text-muted">Mis à jour à {hms.format(refreshedAt)} · toutes les 10 s</p>
      ) : (
        !stale && (
          <p role="status" className="text-sm text-muted">
            Chargement…
          </p>
        )
      )}
      {stale && (
        <p role="alert" className="rounded border border-primary p-2 text-sm">
          {results
            ? "Connexion au classement interrompue : dernières données affichées, nouvel essai dans 10 s."
            : "Classement indisponible pour le moment : nouvel essai dans 10 s."}
        </p>
      )}

      {groups.length > 1 && (
        <div
          role="tablist"
          aria-label={groups.some((g) => g.categoryIds.length > 1) ? "Groupes" : "Catégories"}
          className="flex flex-wrap gap-2"
        >
          {groups.map((g, i) => (
            <button
              key={g.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${g.id}`}
              aria-selected={active === g.id}
              aria-controls={`${base}-panel-${g.id}`}
              tabIndex={active === g.id ? 0 : -1}
              onClick={() => show(g.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={`min-h-11 border-2 border-primary px-3.5 pt-2 pb-1 font-heading text-lg leading-none tracking-wide focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active === g.id ? "bg-primary text-secondary" : "bg-background text-text"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      )}

      {groups
        .filter((g) => g.id === active)
        .map((g) => (
          <section
            key={g.id}
            role={groups.length > 1 ? "tabpanel" : undefined}
            id={`${base}-panel-${g.id}`}
            aria-labelledby={groups.length > 1 ? `${base}-tab-${g.id}` : undefined}
            aria-label={groups.length > 1 ? undefined : g.label}
            className="flex flex-col gap-3"
          >
            {g.categoryIds.length > 1 && (
              <CategoryFilter
                categories={categories.filter((c) => g.categoryIds.includes(c.id))}
                value={filter}
                onChange={setFilter}
              />
            )}
            {standings ? (
              <GroupStandings
                slug={slug}
                group={g}
                rows={standings[g.id] ?? []}
                filter={filter}
                categories={categories}
                finals={finals}
                decorate={decorate}
                tieBreakers={results?.tieBreakers ?? []}
              />
            ) : (
              <p className="text-muted">{stale ? "" : "Chargement du classement…"}</p>
            )}
          </section>
        ))}
    </div>
  );
}

/** Puces de filtre d'un groupe fusionné : « Toutes » ou une de ses catégories (rangs renumérotés dans la catégorie). */
function CategoryFilter({
  categories,
  value,
  onChange,
}: {
  categories: { id: string; label: string }[];
  value: string | null;
  onChange: (categoryId: string | null) => void;
}) {
  const chip = (selected: boolean) =>
    `min-h-11 rounded-full border-2 border-primary px-4 py-2 text-sm font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      selected ? "bg-primary text-on-primary" : "bg-background text-text"
    }`;
  return (
    <div role="group" aria-label="Filtrer par catégorie" className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={value === null} onClick={() => onChange(null)} className={chip(value === null)}>
        Toutes
      </button>
      {categories.map((c) => (
        <button
          key={c.id}
          type="button"
          aria-pressed={value === c.id}
          onClick={() => onChange(c.id)}
          className={chip(value === c.id)}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

type FinalsRead = ReturnType<typeof useFinals>;

/**
 * Classement d'un groupe de rencontre, ou d'une de ses catégories (`filter` : rangs renumérotés dans la
 * catégorie). Le tableau d'une unité de qualification (catégorie, ou groupe fusionné jusqu'à la fin)
 * devient final (colonne « Place », « 3e ex æquo ») quand sa phase finale est terminée ; sinon
 * préliminaire, avec « Phase finale en cours » et le lien vers le tableau. Un groupe fusionné en première
 * phase seulement, sans filtre, montre le classement préliminaire du groupe et l'état de chaque catégorie.
 * Badge de catégorie sur chaque ligne d'un tableau qui mêle plusieurs catégories.
 */
function GroupStandings({
  slug,
  group,
  rows,
  filter,
  categories,
  finals,
  tieBreakers,
  decorate,
}: {
  slug: string;
  group: StandingsGroup;
  rows: StandingRow[];
  filter: string | null;
  categories: StandingsSnapshot["categories"];
  finals: FinalsRead;
  tieBreakers: TieBreaker[];
  decorate: (teamId: string) => ReactNode;
}) {
  const view = groupStandingsView({ group, rows, filter, categories, finals, tieBreakers });
  return (
    <div className="flex flex-col gap-3">
      {view.units.map((u) => {
        const state = finalsState(finals?.categories.find((x) => x.categoryId === u.id));
        if (state === "none") return null;
        return (
          <p key={u.id} role="status" className="rounded border border-primary p-2 text-sm font-semibold">
            {view.units.length > 1 && `${u.label} : `}
            {state === "in_progress" ? "Phase finale en cours. " : "Phase finale terminée. "}
            <Link href={`/t/${slug}/finale`} className="text-primary underline">
              Voir le tableau
            </Link>
          </p>
        );
      })}
      <RankingTable
        rows={view.rows.map((r) => ({
          ...r,
          place: view.final && r.finalPlace !== undefined ? placeLabel(r.finalPlace, r.tied ?? false) : r.rank,
        }))}
        caption={view.label}
        final={view.final}
        decorate={decorate}
        empty={
          group.categoryIds.length > 1 && !filter
            ? "Aucune équipe classée dans ce groupe."
            : "Aucune équipe classée dans cette catégorie."
        }
      />
    </div>
  );
}

"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import { useFinals } from "@/components/finals/useFinals";
import { useLive } from "@/components/live/LiveProvider";
import {
  computeStandings,
  filterByCategory,
  REST_POINTS,
  type StandingRow,
  type StandingsSnapshot,
} from "@/domain/ranking/standings";
import { categoryFinalStandings, finalsState, placeLabel, qualificationUnits } from "@/lib/finals/views";
import { shiftStandingsSnapshot } from "@/lib/results/public-standings";
import {
  categoryTags,
  snapshotPlayGroups,
  standingsGroups,
  type StandingsGroup,
} from "@/lib/results/standings-tables";
import type { CategoryTag } from "@/lib/schedule/views";
import { useLiveResults } from "./useLiveResults";

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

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
        <div role="tablist" aria-label="Catégories" className="flex flex-wrap gap-2">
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
              className={`min-h-11 rounded border border-primary px-4 py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active === g.id ? "bg-primary text-on-primary" : "text-primary"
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
    `min-h-11 rounded-full border border-primary px-4 py-2 text-sm font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
      selected ? "bg-primary text-on-primary" : "text-primary"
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
}: {
  slug: string;
  group: StandingsGroup;
  rows: StandingRow[];
  filter: string | null;
  categories: StandingsSnapshot["categories"];
  finals: FinalsRead;
  tieBreakers: Parameters<typeof categoryFinalStandings>[3];
}) {
  const merged = group.categoryIds.length > 1;
  const units = qualificationUnits(categories, snapshotPlayGroups(categories, finals?.groups)).filter(
    (u) => u.groupId === group.id,
  );
  const shownUnits = filter ? units.filter((u) => u.categoryIds.includes(filter)) : units;
  // Unité dont le classement est ce tableau (aucune pour un groupe en première phase seulement, sans filtre).
  const unit = shownUnits.length === 1 ? shownUnits[0] : null;
  const unitRows = filter && !unit?.isGroup ? filterByCategory(rows, filter) : rows;
  const cat = unit ? finals?.categories.find((x) => x.categoryId === unit.id) : undefined;
  let final = finals && cat && finalsState(cat) === "done" ? categoryFinalStandings(unitRows, cat, finals, tieBreakers) : null;
  // Groupe fusionné jusqu'à la fin, filtré : places du groupe gardées (un seul podium par groupe).
  if (final && filter && unit?.isGroup) final = final.filter((r) => r.categoryId === filter);
  const shown = final ?? (filter ? filterByCategory(rows, filter) : rows);
  const tags = merged && !filter ? categoryTags(categories) : null;
  const label = filter ? (categories.find((c) => c.id === filter)?.label ?? group.label) : group.label;
  return (
    <div className="flex flex-col gap-3">
      {shownUnits.map((u) => {
        const state = finalsState(finals?.categories.find((x) => x.categoryId === u.id));
        if (state === "none") return null;
        return (
          <p key={u.id} role="status" className="rounded border border-primary p-2 text-sm font-semibold">
            {shownUnits.length > 1 && `${u.label} : `}
            {state === "in_progress" ? "Phase finale en cours. " : "Phase finale terminée. "}
            <Link href={`/t/${slug}/finale`} className="text-primary underline">
              Voir le tableau
            </Link>
          </p>
        );
      })}
      <StandingsTable
        rows={shown.map((r) => ({ ...r, category: tags?.get(r.categoryId) ?? null }))}
        caption={label}
        final={final !== null}
        empty={merged && !filter ? "Aucune équipe classée dans ce groupe." : "Aucune équipe classée dans cette catégorie."}
      />
    </div>
  );
}

function StandingsTable({
  rows,
  caption,
  final = false,
  empty,
}: {
  rows: (StandingRow & { finalPlace?: number; tied?: boolean; category: CategoryTag | null })[];
  caption: string;
  final?: boolean;
  /** Texte d'un tableau sans équipe. */
  empty: string;
}) {
  if (rows.length === 0) return <p className="text-muted">{empty}</p>;
  const th = "px-1.5 py-2 font-semibold whitespace-nowrap";
  const num = `${th} text-right`;
  const td = "px-1.5 py-2 tabular-nums whitespace-nowrap";
  const showBonus = rows.some((r) => r.bonus > 0);
  const tdNum = `${td} text-right`;
  return (
    <table className="w-full border-collapse text-sm sm:text-base">
      <caption className="sr-only">{final ? "Classement final" : "Classement"} {caption}</caption>
      <thead>
        <tr className="border-b-2 border-text">
          <th scope="col" className={`${th} text-left`}>
            {final ? "Place" : <abbr title="Rang">#</abbr>}
          </th>
          <th scope="col" className={`${th} w-full text-left`}>
            Équipe
          </th>
          <th scope="col" className={num}>
            <abbr title="Points">Pts</abbr>
          </th>
          {showBonus && (
            <th scope="col" className={num}>
              <abbr title="Bonus qualificatif, compris dans les points">Bonus</abbr>
            </th>
          )}
          <th scope="col" className={num}>
            <abbr title="Rencontres jouées">J</abbr>
          </th>
          <th scope="col" className={num}>
            <abbr title="Victoires, nuls, défaites">V-N-D</abbr>
          </th>
          <th scope="col" className={num}>
            <abbr title="Différence de buts">Diff</abbr>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.teamId} className={`border-b border-muted ${r.forfeit ? "text-muted" : ""}`}>
            <td className={`${td} text-left font-heading text-lg`}>{final && r.finalPlace !== undefined ? placeLabel(r.finalPlace, r.tied ?? false) : r.rank}</td>
            <td className="px-1.5 py-2 break-words">
              {r.number !== null && <span className="font-semibold">n° {r.number} </span>}
              {r.name}
              {r.category && <CategoryBadge {...r.category} />}
              {r.forfeit && (
                <span className="ml-2 rounded border border-muted px-1.5 text-xs font-semibold uppercase">forfait</span>
              )}
            </td>
            <td className={`${tdNum} font-heading text-lg`}>{r.points}</td>
            {showBonus && <td className={tdNum}>{r.bonus > 0 ? `+${r.bonus}` : ""}</td>}
            <td className={tdNum}>{r.played}</td>
            <td className={tdNum}>
              {r.wins}-{r.draws}-{r.losses}
            </td>
            <td className={tdNum}>{signed(r.goalDiff)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

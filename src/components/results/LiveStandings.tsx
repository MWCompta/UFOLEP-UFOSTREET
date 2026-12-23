"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useFinals } from "@/components/finals/useFinals";
import { useLive } from "@/components/live/LiveProvider";
import { computeStandings, REST_POINTS, type StandingRow, type StandingsSnapshot } from "@/domain/ranking/standings";
import { categoryFinalStandings, finalsState, placeLabel } from "@/lib/finals/views";
import { shiftStandingsSnapshot } from "@/lib/results/public-standings";
import { useLiveResults } from "./useLiveResults";

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * Classement public en direct (spec § 6.5) : onglets par catégorie, calcul dans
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
  const [active, setActive] = useState(categories[0]?.id ?? "");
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
    const n = categories.length;
    const next = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : null;
    if (next === null) return;
    e.preventDefault();
    setActive(categories[next].id);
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

      {categories.length > 1 && (
        <div role="tablist" aria-label="Catégories" className="flex flex-wrap gap-2">
          {categories.map((c, i) => (
            <button
              key={c.id}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${c.id}`}
              aria-selected={active === c.id}
              aria-controls={`${base}-panel-${c.id}`}
              tabIndex={active === c.id ? 0 : -1}
              onClick={() => setActive(c.id)}
              onKeyDown={(e) => onKey(e, i)}
              className={`min-h-11 rounded border border-primary px-4 py-2 font-semibold focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                active === c.id ? "bg-primary text-on-primary" : "text-primary"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {categories
        .filter((c) => c.id === active)
        .map((c) => (
          <section
            key={c.id}
            role={categories.length > 1 ? "tabpanel" : undefined}
            id={`${base}-panel-${c.id}`}
            aria-labelledby={categories.length > 1 ? `${base}-tab-${c.id}` : undefined}
            aria-label={categories.length > 1 ? undefined : c.label}
          >
            {standings ? (
              <CategoryStandings
                slug={slug}
                rows={standings[c.id] ?? []}
                caption={c.label}
                finals={finals}
                categoryId={c.id}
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

type FinalsRead = ReturnType<typeof useFinals>;

/**
 * Classement d'une catégorie : final (colonne « Place », « 3e ex æquo ») quand sa phase finale est
 * terminée ; sinon préliminaire, avec « Phase finale en cours » et le lien vers le tableau.
 */
function CategoryStandings({
  slug,
  rows,
  caption,
  finals,
  categoryId,
  tieBreakers,
}: {
  slug: string;
  rows: StandingRow[];
  caption: string;
  finals: FinalsRead;
  categoryId: string;
  tieBreakers: Parameters<typeof categoryFinalStandings>[3];
}) {
  const cat = finals?.categories.find((x) => x.categoryId === categoryId);
  const state = finalsState(cat);
  const final =
    finals && cat && state === "done" ? categoryFinalStandings(rows, cat, finals, tieBreakers) : null;
  return (
    <div className="flex flex-col gap-3">
      {state !== "none" && (
        <p role="status" className="rounded border border-primary p-2 text-sm font-semibold">
          {state === "in_progress" ? "Phase finale en cours. " : "Phase finale terminée. "}
          <Link href={`/t/${slug}/finale`} className="text-primary underline">
            Voir le tableau
          </Link>
        </p>
      )}
      <StandingsTable rows={final ?? rows} caption={caption} final={final !== null} />
    </div>
  );
}

function StandingsTable({
  rows,
  caption,
  final = false,
}: {
  rows: (StandingRow & { finalPlace?: number; tied?: boolean })[];
  caption: string;
  final?: boolean;
}) {
  if (rows.length === 0) return <p className="text-muted">Aucune équipe classée dans cette catégorie.</p>;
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

"use client";

import { useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { computeStandings, REST_POINTS, type StandingRow, type StandingsSnapshot } from "@/domain/ranking/standings";
import { useLiveResults } from "./useLiveResults";

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * Classement public en direct (spec § 6.5) : onglets par catégorie, calcul dans
 * le navigateur à chaque lecture de `public_results` (toutes les 10 s). Colonnes :
 * rang, équipe, points, jouées, V-N-D, différence ; aucune donnée de joueur·se.
 */
export function LiveStandings({ slug, snapshot }: { slug: string; snapshot: StandingsSnapshot }) {
  const { results, stale, refreshedAt } = useLiveResults(slug);
  const categories = snapshot.categories;
  const [active, setActive] = useState(categories[0]?.id ?? "");
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const base = useId();

  const standings = useMemo(() => {
    if (!results || !refreshedAt) return null;
    return computeStandings({
      snapshot,
      results: results.results,
      story: results.story,
      teamStatus: results.teamStatus,
      forfeitSince: results.forfeitSince,
      draws: results.draws,
      classicWorkshopIds: results.classicWorkshopIds,
      tieBreakers: results.tieBreakers,
      restPoints: REST_POINTS,
      now: refreshedAt,
    });
  }, [snapshot, results, refreshedAt]);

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
              <StandingsTable rows={standings[c.id] ?? []} caption={c.label} />
            ) : (
              <p className="text-muted">{stale ? "" : "Chargement du classement…"}</p>
            )}
          </section>
        ))}
    </div>
  );
}

function StandingsTable({ rows, caption }: { rows: StandingRow[]; caption: string }) {
  if (rows.length === 0) return <p className="text-muted">Aucune équipe classée dans cette catégorie.</p>;
  const th = "px-1.5 py-2 font-semibold whitespace-nowrap";
  const num = `${th} text-right`;
  const td = "px-1.5 py-2 tabular-nums whitespace-nowrap";
  const tdNum = `${td} text-right`;
  return (
    <table className="w-full border-collapse text-sm sm:text-base">
      <caption className="sr-only">Classement {caption}</caption>
      <thead>
        <tr className="border-b-2 border-text">
          <th scope="col" className={`${th} text-left`}>
            <abbr title="Rang">#</abbr>
          </th>
          <th scope="col" className={`${th} w-full text-left`}>
            Équipe
          </th>
          <th scope="col" className={num}>
            <abbr title="Points">Pts</abbr>
          </th>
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
            <td className={`${td} text-left font-heading text-lg`}>{r.rank}</td>
            <td className="px-1.5 py-2 break-words">
              {r.number !== null && <span className="font-semibold">n° {r.number} </span>}
              {r.name}
              {r.forfeit && (
                <span className="ml-2 rounded border border-muted px-1.5 text-xs font-semibold uppercase">forfait</span>
              )}
            </td>
            <td className={`${tdNum} font-heading text-lg`}>{r.points}</td>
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

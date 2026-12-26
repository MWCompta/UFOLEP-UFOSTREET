"use client";

import { useId } from "react";
import { useLive } from "@/components/live/LiveProvider";
import { recentResults, recentSlotKey as slotKey } from "@/lib/results/recent";
import type { RecentResultsLabels } from "@/lib/results/recent-labels";
import type { PublicResults } from "@/lib/results/schemas";
import type { LiveResultsState } from "@/lib/results/live";
import { useLiveResults } from "./useLiveResults";

const hms = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium", timeZone: "Europe/Paris" });
const hhmm = (iso: string) => iso.slice(11, 16);

type Result = PublicResults["results"][number];

const OUTCOME: Record<Result["teams"][number]["outcome"], string | null> = {
  win: "Victoire",
  draw: "Nul",
  loss: "Défaite",
  none: null,
};

/**
 * Derniers résultats saisis d'une équipe ou d'un atelier (pages publiques), lus en
 * direct dans le navigateur (`public_results`, toutes les 10 s). Score et points
 * de classement seulement : ni joueur·se, ni motif ou auteur de correction. Les
 * rencontres d'un atelier fermé sont retirées (ateliers fermés lus par `LiveProvider`).
 */
export function RecentResults({
  slug,
  focus,
  labels,
  limit = 5,
  read,
}: {
  slug: string;
  focus: { teamId: string } | { workshopId: string };
  labels: RecentResultsLabels;
  limit?: number;
  /** Lecture déjà faite par la page ; sinon le composant lit lui-même. */
  read?: LiveResultsState;
}) {
  const own = useLiveResults(read ? null : slug);
  const { results, stale, refreshedAt } = read ?? own;
  const closedWorkshopIds = useLive().live?.closedWorkshopIds ?? [];
  const headingId = useId();
  const teams = new Map(labels.teams.map((t) => [t.teamId, t]));
  const workshops = new Map(labels.workshops.map((w) => [w.id, w.label]));
  const teamName = (id: string) => {
    const t = teams.get(id);
    return t ? (t.number !== null ? `n° ${t.number} ${t.name}` : t.name) : "Équipe";
  };
  const focusTeam = "teamId" in focus ? focus.teamId : null;
  const focusWorkshop = "workshopId" in focus ? focus.workshopId : null;
  const workshopClosed = focusWorkshop !== null && closedWorkshopIds.includes(focusWorkshop);

  const list = recentResults(results?.results ?? [], focus, labels.slots, closedWorkshopIds, limit);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-2xl">
        Derniers résultats
      </h2>
      {stale ? (
        <p role="status" className="text-sm text-muted">
          {results
            ? "Connexion interrompue : dernières données affichées, nouvel essai dans 10 s."
            : "Résultats indisponibles pour le moment : nouvel essai dans 10 s."}
        </p>
      ) : refreshedAt ? (
        <p className="text-sm text-muted">Mis à jour à {hms.format(refreshedAt)}</p>
      ) : (
        <p role="status" className="text-sm text-muted">
          Chargement…
        </p>
      )}
      {results &&
        (list.length === 0 ? (
          <p className="text-muted">
            {workshopClosed ? "Atelier fermé : ses résultats ne comptent pas." : "Aucun résultat saisi pour le moment."}
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {list.map((r) => {
              const slot = labels.slots[slotKey(r)];
              const mine = focusTeam ? r.teams.find((t) => t.teamId === focusTeam) : undefined;
              const verdict = mine ? (mine.forfeit ? "Forfait" : OUTCOME[mine.outcome]) : null;
              return (
                <li key={r.matchId} className="flex flex-col gap-1 rounded border border-text bg-background px-3 py-2">
                  <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted">
                    {slot && (
                      <span>
                        <span className="font-heading text-base text-text">{hhmm(slot.start)}</span> {slot.label}
                      </span>
                    )}
                    {focusTeam && <span className="font-semibold text-text">{workshops.get(r.workshopId)}</span>}
                    {verdict && (
                      <span className="ml-auto rounded bg-secondary px-1.5 font-semibold text-on-secondary">{verdict}</span>
                    )}
                  </p>
                  <ul className="flex flex-col">
                    {r.teams.map((t) => (
                      <li
                        key={t.teamId}
                        className={`flex items-baseline gap-2 ${t.teamId === focusTeam ? "font-semibold" : ""}`}
                      >
                        <span className="min-w-0 flex-1 break-words">
                          {teamName(t.teamId)}
                          {t.forfeit && <span className="ml-1 text-xs uppercase text-muted">forfait</span>}
                        </span>
                        {(t.score ?? t.goalsFor) !== null && (
                          // Duel par forfait : pas de score saisi, le score de forfait (goalsFor) est affiché.
                          <span className="font-heading text-lg tabular-nums">{t.score ?? t.goalsFor}</span>
                        )}
                        <span className="w-14 text-right text-sm text-muted tabular-nums">
                          {t.points} pt{t.points > 1 ? "s" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ol>
        ))}
    </section>
  );
}

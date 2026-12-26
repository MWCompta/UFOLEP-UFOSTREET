import type { PublicResults } from "@/lib/results/schemas";

type Result = PublicResults["results"][number];

/**
 * Derniers résultats (10), plus récents d'abord ; les ateliers fermés sont annoncés
 * (« Atelier … fermé », spec § 5.3) et leurs résultats ne sont pas listés. Score et
 * points seulement : aucune donnée de joueur·se.
 */
export function ScreenRecent({
  results,
  closed,
  teamName,
  workshopLabel,
  slotLabel,
}: {
  /** null : résultats pas encore lus. */
  results: Result[] | null;
  /** Libellés des ateliers fermés. */
  closed: string[];
  teamName: (teamId: string) => string;
  workshopLabel: (workshopId: string) => string;
  slotLabel: (r: Result) => string;
}) {
  return (
    <section aria-label="Derniers résultats" className="flex min-h-0 flex-1 flex-col gap-4">
      <h2 className="text-6xl leading-none">
        <span className="brush">Derniers</span> résultats
      </h2>
      {closed.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {closed.map((label) => (
            <li key={label} className="border-4 border-primary bg-accent px-4 pt-2 pb-1 font-heading text-3xl text-white">
              Atelier {label} fermé
            </li>
          ))}
        </ul>
      )}
      {results === null ? (
        <p className="text-4xl text-muted">Chargement…</p>
      ) : results.length === 0 ? (
        <p className="text-4xl text-muted">Aucun résultat saisi pour le moment.</p>
      ) : (
        <ol className="flex min-h-0 flex-col">
          {results.map((r) => (
            <li key={r.matchId} className="flex items-baseline gap-6 border-b-2 border-primary/15 py-1.5 text-3xl">
              <span className="w-72 shrink-0 truncate text-2xl text-muted">
                {slotLabel(r)} · {workshopLabel(r.workshopId)}
              </span>
              <span className="flex min-w-0 flex-1 flex-wrap gap-x-8">
                {r.teams.map((t) => (
                  <span key={t.teamId} className="flex items-baseline gap-3 whitespace-nowrap">
                    <span className={t.outcome === "win" ? "font-semibold" : ""}>{teamName(t.teamId)}</span>
                    {(t.score ?? t.goalsFor) !== null && (
                      <span className="font-heading text-5xl tabular-nums">{t.score ?? t.goalsFor}</span>
                    )}
                    {t.forfeit && <span className="text-xl uppercase text-muted">forfait</span>}
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

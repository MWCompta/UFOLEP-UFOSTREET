import type { PodiumRow } from "@/lib/live/screen-views";

/** Podium de chaque catégorie (place ≤ 3, ex æquo inclus ; classement final si les finales sont terminées), côte à côte. */
export function ScreenPodium({
  categories,
  podium,
}: {
  categories: { id: string; label: string }[];
  podium: Record<string, PodiumRow[]>;
}) {
  const shown = categories.filter((c) => (podium[c.id]?.length ?? 0) > 0);
  return (
    <section aria-label="Podium" className="flex min-h-0 flex-1 flex-col gap-6">
      <h2 className="text-center text-7xl">Podium</h2>
      {shown.length === 0 ? (
        <p className="text-center text-4xl text-muted">Classement en cours de calcul…</p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-10" style={{ gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
          {shown.map((c) => (
            <div key={c.id} className="flex min-w-0 flex-col gap-4">
              <h3 className="border-b-4 border-secondary pb-2 text-5xl break-words">{c.label}</h3>
              <ol className="flex flex-col gap-3">
                {podium[c.id].map((r) => (
                  <li
                    key={r.teamId}
                    className={`flex items-baseline gap-4 rounded px-4 py-3 ${
                      r.place === 1 ? "bg-primary text-on-primary" : "border-2 border-text"
                    }`}
                  >
                    {/* Largeur fixe (« 3e ex æquo » tient) : les noms des équipes restent alignés. */}
                    <span className="w-[10ch] shrink-0 font-heading text-4xl whitespace-nowrap">{r.label}</span>
                    <span className="min-w-0 flex-1 truncate text-4xl font-semibold">
                      {r.number !== null && `n° ${r.number} `}
                      {r.name}
                    </span>
                    {r.points !== null && (
                      <span className="shrink-0 font-heading text-4xl tabular-nums">{r.points} pts</span>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

import { CategoryBadge } from "@/components/categories/CategoryBadge";
import type { QualificationUnit } from "@/lib/finals/views";
import type { PodiumRow } from "@/lib/live/screen-views";
import type { CategoryTag } from "@/lib/schedule/views";

/**
 * Podium de chaque unité de qualification (catégorie, ou groupe fusionné jusqu'à la fin ; place ≤ 3,
 * ex æquo inclus ; classement final si les finales sont terminées), côte à côte. Sur le podium d'un
 * groupe, chaque équipe porte le badge de sa catégorie.
 */
export function ScreenPodium({
  units,
  podium,
  tags,
}: {
  units: Pick<QualificationUnit, "id" | "label" | "isGroup">[];
  podium: Record<string, PodiumRow[]>;
  /** Badges des catégories des groupes fusionnés. */
  tags: Map<string, CategoryTag>;
}) {
  const shown = units.filter((u) => (podium[u.id]?.length ?? 0) > 0);
  return (
    <section aria-label="Podium" className="flex min-h-0 flex-1 flex-col gap-6">
      <h2 className="text-center text-7xl">
        <span className="brush">Podium</span>
      </h2>
      {shown.length === 0 ? (
        <p className="text-center text-4xl text-muted">Classement en cours de calcul…</p>
      ) : (
        <div className="grid min-h-0 flex-1 gap-10" style={{ gridTemplateColumns: `repeat(${shown.length}, 1fr)` }}>
          {shown.map((u) => (
            <div key={u.id} className="flex min-w-0 flex-col gap-4">
              <h3 className="border-b-4 border-secondary pb-2 text-5xl break-words">{u.label}</h3>
              <ol className="flex flex-col gap-3">
                {podium[u.id].map((r) => {
                  const tag = u.isGroup ? tags.get(r.categoryId) : undefined;
                  return (
                    <li
                      key={r.teamId}
                      className={`flex items-baseline gap-4 border-4 border-primary px-4 py-3 ${
                        r.place === 1 ? "bg-secondary text-on-secondary" : "bg-background"
                      }`}
                    >
                      {/* Largeur fixe (« 3e ex æquo » tient) : les noms des équipes restent alignés. */}
                      <span className="w-[10ch] shrink-0 font-heading text-4xl whitespace-nowrap">{r.label}</span>
                      <span className="min-w-0 flex-1 truncate text-4xl font-semibold">
                        {r.number !== null && `n° ${r.number} `}
                        {r.name}
                      </span>
                      {tag && <CategoryBadge {...tag} className="shrink-0 text-2xl" />}
                      {r.points !== null && (
                        <span className="shrink-0 font-heading text-4xl tabular-nums">{r.points} pts</span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

import type { ReactNode } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import type { StandingsTableRow } from "@/lib/results/standings-tables";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/**
 * Une page du classement d'un groupe de rencontre (10 équipes), lisible à 10 m : la catégorie, ou un
 * groupe fusionné (« Mixte + Féminine ») avec le badge de catégorie de chaque équipe.
 */
export function ScreenStandings({
  label,
  rows,
  page,
  pages,
  showBonus,
  decorate,
}: {
  label: string;
  rows: StandingsTableRow[];
  page: number;
  pages: number;
  /** Au moins une équipe du groupe a un bonus qualificatif. */
  showBonus: boolean;
  /** Badges, défis réussis ou trophées de l'équipe, à la suite de son nom (module 8 § 10). */
  decorate?: (teamId: string) => ReactNode;
}) {
  const th = "px-4 pt-2.5 pb-1.5 font-heading font-normal tracking-wide whitespace-nowrap";
  const td = "px-4 py-1.5 tabular-nums whitespace-nowrap";
  return (
    <section aria-label={`Classement ${label}`} className="flex min-h-0 flex-1 flex-col gap-4">
      <h2 className="flex items-baseline gap-6 text-6xl leading-none">
        <span className="brush">Classement</span> {label}
        {pages > 1 && <span className="text-4xl text-muted">{`${page}/${pages}`}</span>}
      </h2>
      <table className="w-full border-collapse text-4xl">
        <thead className="text-3xl">
          <tr className="bg-primary text-on-primary">
            <th scope="col" className={`${th} text-left`}>
              <abbr title="Rang">#</abbr>
            </th>
            <th scope="col" className={`${th} w-full text-left`}>
              Équipe
            </th>
            <th scope="col" className={`${th} text-right`}>
              <abbr title="Points">Pts</abbr>
            </th>
            {showBonus && (
              <th scope="col" className={`${th} text-right`}>
                <abbr title="Bonus qualificatif">Bonus</abbr>
              </th>
            )}
            <th scope="col" className={`${th} text-right`}>
              <abbr title="Rencontres jouées">J</abbr>
            </th>
            <th scope="col" className={`${th} text-right`}>
              <abbr title="Victoires, nuls, défaites">V-N-D</abbr>
            </th>
            <th scope="col" className={`${th} text-right`}>
              <abbr title="Différence de buts">Diff</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            // 1er une fois des matchs joués (avant, toutes les équipes sont 1res ex æquo), comme RankingTable.
            const first = !r.forfeit && r.rank === 1 && r.played > 0;
            // Fond posé sur chaque cellule et filets opaques : la ligne du 1er reste jaune d’un bloc (cellule du nom tronquée comprise).
            const hl = first ? "bg-secondary" : "";
            return (
              <tr
                key={r.teamId}
                className={`border-b-2 ${hl ? "border-secondary" : "border-[color-mix(in_srgb,var(--color-primary)_15%,var(--color-paper))]"} ${r.forfeit ? "text-muted" : first ? "text-on-secondary" : ""}`}
              >
                <td className={`${td} ${hl} font-heading`}>{r.rank}</td>
                <td className={`max-w-0 truncate px-4 py-1.5 ${hl}`}>
                  {r.number !== null && <span className="font-semibold">n° {r.number} </span>}
                  {r.name}
                  {r.category && <CategoryBadge {...r.category} className="text-2xl align-middle" />}
                  {r.forfeit && <span className="ml-3 text-2xl font-semibold uppercase">forfait</span>}
                  {decorate && <span className="ml-3 inline-flex align-middle">{decorate(r.teamId)}</span>}
                </td>
                <td className={`${td} ${hl} text-right font-heading`}>{r.points}</td>
                {showBonus && <td className={`${td} ${hl} text-right`}>{r.bonus > 0 ? `+${r.bonus}` : ""}</td>}
                <td className={`${td} ${hl} text-right`}>{r.played}</td>
                <td className={`${td} ${hl} text-right`}>
                  {r.wins}-{r.draws}-{r.losses}
                </td>
                <td className={`${td} ${hl} text-right`}>{signed(r.goalDiff)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

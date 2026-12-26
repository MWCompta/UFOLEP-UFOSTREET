import type { ReactNode } from "react";
import { CategoryBadge } from "@/components/categories/CategoryBadge";
import type { CategoryTag } from "@/lib/schedule/views";

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

/** Ligne d'un tableau de classement ; `place` déjà calculée (rang, ou « 3e ex æquo » en classement final). */
export type RankingRow = {
  /** Clé de la ligne ; à défaut, sa position. */
  teamId?: string;
  place: string | number;
  number: number | null;
  name: string;
  category: CategoryTag | null;
  forfeit: boolean;
  points: number;
  bonus: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalDiff: number;
};

/**
 * Tableau de classement (classement public en direct, résultats d'un tournoi terminé) : place, équipe
 * (numéro, badge de catégorie, forfait), points, bonus (colonne seulement si une équipe en a), jouées,
 * V-N-D, différence ; aucune donnée de joueur·se.
 */
export function RankingTable({
  rows,
  caption,
  final = false,
  empty,
  decorate,
}: {
  rows: RankingRow[];
  /** Nom du groupe ou de la catégorie (légende lue par les lecteurs d'écran). */
  caption: string;
  /** Classement final : colonne « Place » au lieu de « # ». */
  final?: boolean;
  /** Texte d'un tableau sans équipe. */
  empty: string;
  /** Badges, défis ou trophées d'une équipe, sous son nom. */
  decorate?: (teamId: string) => ReactNode;
}) {
  if (rows.length === 0) return <p className="text-muted">{empty}</p>;
  const th = "px-2 pt-2.5 pb-1.5 font-heading text-lg leading-none font-normal tracking-wide whitespace-nowrap";
  const num = `${th} text-right`;
  const td = "px-2 py-2 tabular-nums whitespace-nowrap";
  const showBonus = rows.some((r) => r.bonus > 0);
  const tdNum = `${td} text-right`;
  const abbr = "no-underline";
  // Première place (ex æquo compris) surlignée en jaune pâle, dès qu'elle a joué (pas avant le premier match).
  const first = rows[0].place;
  const leader = (r: RankingRow) => r.place === first && r.played > 0 && !r.forfeit;
  return (
    <div className="panel max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-sm sm:text-base">
        <caption className="sr-only">
          {final ? "Classement final" : "Classement"} {caption}
        </caption>
        <thead>
          <tr className="bg-primary text-on-primary">
            <th scope="col" className={`${th} text-left`}>
              {final ? "Place" : <abbr title="Rang" className={abbr}>#</abbr>}
            </th>
            <th scope="col" className={`${th} w-full text-left`}>
              Équipe
            </th>
            <th scope="col" className={num}>
              <abbr title="Points" className={abbr}>Pts</abbr>
            </th>
            {showBonus && (
              <th scope="col" className={num}>
                <abbr title="Bonus qualificatif, compris dans les points" className={abbr}>Bonus</abbr>
              </th>
            )}
            <th scope="col" className={num}>
              <abbr title="Rencontres jouées" className={abbr}>J</abbr>
            </th>
            <th scope="col" className={num}>
              <abbr title="Victoires, nuls, défaites" className={abbr}>V-N-D</abbr>
            </th>
            <th scope="col" className={num}>
              <abbr title="Différence de buts" className={abbr}>Diff</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.teamId ?? i}
              className={`border-t-2 border-primary ${r.forfeit ? "text-muted" : ""} ${leader(r) ? "bg-secondary/25" : ""}`}
            >
              <td className={`${td} text-left font-heading text-2xl leading-none`}>{r.place}</td>
              <td className="px-2 py-2 font-semibold break-words">
                {r.number !== null && <span>n° {r.number} </span>}
                {r.name}
                {r.category && <CategoryBadge {...r.category} />}
                {r.forfeit && (
                  <span className="ml-2 rounded border border-muted px-1.5 text-xs font-semibold uppercase">forfait</span>
                )}
                {r.teamId !== undefined && decorate?.(r.teamId)}
              </td>
              <td className={`${tdNum} font-heading text-xl leading-none`}>{r.points}</td>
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
    </div>
  );
}

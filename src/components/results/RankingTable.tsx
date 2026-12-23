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
}: {
  rows: RankingRow[];
  /** Nom du groupe ou de la catégorie (légende lue par les lecteurs d'écran). */
  caption: string;
  /** Classement final : colonne « Place » au lieu de « # ». */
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
        {rows.map((r, i) => (
          <tr key={r.teamId ?? i} className={`border-b border-muted ${r.forfeit ? "text-muted" : ""}`}>
            <td className={`${td} text-left font-heading text-lg`}>{r.place}</td>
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

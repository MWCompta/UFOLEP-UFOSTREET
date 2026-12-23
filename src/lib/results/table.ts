/**
 * Table de marque : calculs purs de la grille ateliers × tours (états des
 * rencontres), des égalités à départager et du barème 11 Story. Sans accès à la
 * base, utilisables dans le navigateur (rafraîchissement toutes les 10 s).
 */
import type { StandingRow, TieBreaker } from "@/domain/ranking/standings";
import type { PublishedSnapshot } from "@/domain/schedule/snapshot";
import { UFOSTREET_DEFAULT_RULES, type ScoringRule } from "@/domain/scoring/rules";
import type { StaffResults } from "./schemas";

export type CellState = "missing" | "ongoing" | "upcoming" | "saved" | "forfeit" | "corrected";

/** Partie de staff_results lue par la grille. */
export type TableResults = Pick<StaffResults, "matches" | "results" | "corrections" | "teamStatus" | "forfeitSince">;

export type TableCell = {
  matchId: string;
  dayIndex: number;
  phase: "rotation" | "rupture";
  round: number | null;
  breakIndex: number | null;
  workshopId: string;
  /** Groupe de rencontre (la catégorie pour un groupe seul). */
  groupId: string;
  start: string;
  end: string;
  state: CellState;
  /** Équipes forfait dans le résultat enregistré. */
  forfeitTeamIds: string[];
  /**
   * À vérifier par la table : victoire par forfait d'une équipe elle-même déclarée
   * forfait avant le début de la rencontre (double forfait déclaré en deux fois), ou
   * rencontre non saisie d'une équipe déclarée forfait pendant son créneau (rencontre
   * commencée : non marquée forfait automatiquement, spec § 6.12.7).
   */
  check: boolean;
};

/**
 * État de chaque rencontre placée dans le planning publié : `corrected` (au moins
 * une correction tracée), sinon `forfeit` (une équipe forfait au résultat), sinon
 * `saved` ; sans résultat, `missing` une fois le créneau terminé, `ongoing` pendant,
 * `upcoming` avant.
 * Les rencontres dont le tour ou le bloc est absent de l'instantané sont ignorées.
 */
export function tableCells(snapshot: PublishedSnapshot, results: TableResults, now: Date): TableCell[] {
  const byMatch = new Map(results.results.map((r) => [r.matchId, r]));
  const corrected = new Set(results.corrections.map((c) => c.matchId));
  const t = now.getTime();
  const cells: TableCell[] = [];
  for (const m of results.matches) {
    const slot =
      m.phase === "rotation"
        ? snapshot.timeline.find((e) => e.kind === "round" && e.round === m.round)
        : snapshot.timeline.find((e) => e.kind !== "round" && e.breakIndex === m.breakIndex);
    if (!slot) continue;
    const r = byMatch.get(m.matchId);
    const forfeitTeamIds = r ? r.teams.filter((x) => x.forfeit).map((x) => x.teamId) : [];
    const start = Date.parse(slot.start);
    const end = Date.parse(slot.end);
    const forfeitAt = (teamId: string) => {
      const since = results.forfeitSince[teamId];
      return results.teamStatus[teamId] === "forfeit" && since !== undefined ? Date.parse(since) : null;
    };
    const winnerForfeited =
      forfeitTeamIds.length > 0 &&
      (r?.teams ?? []).some((x) => {
        const at = x.forfeit ? null : forfeitAt(x.teamId);
        return at !== null && at <= start;
      });
    const forfeitedDuring =
      !r &&
      m.teamIds.some((id) => {
        const at = forfeitAt(id);
        return at !== null && start <= at && at < end;
      });
    const check = winnerForfeited || forfeitedDuring;
    const state: CellState = r
      ? corrected.has(m.matchId)
        ? "corrected"
        : forfeitTeamIds.length > 0
          ? "forfeit"
          : "saved"
      : end <= t
        ? "missing"
        : start <= t
          ? "ongoing"
          : "upcoming";
    cells.push({
      matchId: m.matchId,
      dayIndex: slot.dayIndex,
      phase: m.phase,
      round: m.round,
      breakIndex: m.breakIndex,
      workshopId: m.workshopId,
      groupId: m.groupId,
      start: slot.start,
      end: slot.end,
      state,
      forfeitTeamIds,
      check,
    });
  }
  return cells;
}

export type TableColumn = {
  /** `r<tour>` ou `b<bloc>`. */
  key: string;
  label: string;
  round: number | null;
  breakIndex: number | null;
  start: string;
  end: string;
};

/** Colonnes d'un jour : tours de rotation et blocs rupture, dans l'ordre du déroulé. */
export function tableColumns(snapshot: PublishedSnapshot, dayIndex: number): TableColumn[] {
  return snapshot.timeline
    .filter((e) => e.dayIndex === dayIndex && (e.kind === "round" || e.kind === "rupture"))
    .map((e) =>
      e.kind === "round"
        ? { key: `r${e.round}`, label: `Tour ${e.round}`, round: e.round, breakIndex: null, start: e.start, end: e.end }
        : {
            key: `b${e.breakIndex}`,
            label: e.label,
            round: null,
            breakIndex: e.breakIndex,
            start: e.start,
            end: e.end,
          },
    );
}

/** Égalité d'un groupe de rencontre (`groupId`, clé du classement) au rang `rank`. */
export type TiedGroup = { groupId: string; rank: number; teamIds: string[] };

/**
 * Égalités non départagées (même rang dans le classement d'un groupe) à trancher
 * par tirage au sort : seulement si le tirage figure dans les critères du tournoi.
 */
export function tiedGroups(standings: Record<string, StandingRow[]>, tieBreakers: TieBreaker[]): TiedGroup[] {
  if (!tieBreakers.includes("draw")) return [];
  const groups: TiedGroup[] = [];
  for (const [groupId, rows] of Object.entries(standings)) {
    const byRank = new Map<number, string[]>();
    for (const r of rows) byRank.set(r.rank, [...(byRank.get(r.rank) ?? []), r.teamId]);
    for (const [rank, teamIds] of byRank) if (teamIds.length > 1) groups.push({ groupId, rank, teamIds });
  }
  return groups;
}

/**
 * Tirage enregistré d'un groupe de rencontre après le tirage d'une égalité : les
 * équipes à égalité sont retirées puis ajoutées dans l'ordre tiré. Seul l'ordre
 * relatif des équipes d'une même égalité compte au classement.
 */
export function mergeDraw(existing: string[], groupOrder: string[]): string[] {
  const group = new Set(groupOrder);
  return [...existing.filter((id) => !group.has(id)), ...groupOrder];
}

type ContractRule = Extract<ScoringRule, { type: "contract" }>;

/** Barème 11 Story : `contract` de l'atelier « 11 Story » s'il existe, sinon le barème par défaut. */
export function storyRule(
  workshops: { id: string; label: string }[],
  rules: Map<string, ScoringRule | null>,
): ContractRule {
  for (const w of workshops) {
    const rule = rules.get(w.id);
    if (/11\s*story/i.test(w.label) && rule?.type === "contract") return rule;
  }
  return UFOSTREET_DEFAULT_RULES.contract as ContractRule;
}

/**
 * Groupes de rencontre dont toutes les rencontres du planning ont un résultat
 * (aucune `missing`, `ongoing` ni `upcoming`) : leurs égalités ne bougeront plus,
 * le tirage au sort peut être fait. Un groupe sans rencontre n'y figure pas.
 * Les rencontres des ateliers fermés (`closedWorkshopIds`) ne comptent pas au
 * classement : elles sont ignorées.
 */
export function settledGroups(cells: TableCell[], closedWorkshopIds: readonly string[] = []): Set<string> {
  const open = new Set<string>();
  const all = new Set<string>();
  const closed = new Set(closedWorkshopIds);
  for (const c of cells) {
    if (closed.has(c.workshopId)) continue;
    all.add(c.groupId);
    if (c.state === "missing" || c.state === "ongoing" || c.state === "upcoming") open.add(c.groupId);
  }
  return new Set([...all].filter((id) => !open.has(id)));
}

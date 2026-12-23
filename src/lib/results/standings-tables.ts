/**
 * Tableaux de classement par groupe de rencontre (spec § 5.3) : un tableau par groupe, titré du nom
 * du groupe (« Mixte + Féminine »), badge de catégorie sur chaque ligne d'un groupe fusionné ;
 * filtre par catégorie qui renumérote les rangs. Fonctions pures, lues par le classement public, la
 * table de marque et l'écran. Sans fusion : un tableau par catégorie, sans badge, comme avant.
 */
import type { FinalStandingRow } from "@/domain/finals/placements";
import { filterByCategory, type StandingRow, type StandingsSnapshot, type TieBreaker } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
import type { PublicFinals } from "@/lib/finals/schemas";
import { categoryFinalStandings, finalsState, qualificationUnits, type QualificationUnit } from "@/lib/finals/views";
import type { CategoryTag } from "@/lib/schedule/views";

type Category = StandingsSnapshot["categories"][number];

/** Groupe de rencontre de l'instantané : nom = libellés de ses catégories joints par « + ». */
export type StandingsGroup = { id: string; label: string; categoryIds: string[] };

/** Groupes de l'instantané, dans l'ordre de leur première catégorie (ordre `sort_order` de l'instantané). */
export function standingsGroups(categories: Category[]): StandingsGroup[] {
  const groups = new Map<string, { id: string; labels: string[]; categoryIds: string[] }>();
  for (const c of categories) {
    const g = groups.get(c.groupId) ?? { id: c.groupId, labels: [], categoryIds: [] };
    g.labels.push(c.label);
    g.categoryIds.push(c.id);
    groups.set(c.groupId, g);
  }
  return [...groups.values()].map((g) => ({ id: g.id, label: g.labels.join(" + "), categoryIds: g.categoryIds }));
}

/**
 * Badge de chaque catégorie d'un groupe fusionné (rien pour une catégorie seule) ; couleur = rang de
 * la catégorie dans l'instantané, comme dans les grilles du planning.
 */
export function categoryTags(categories: Category[]): Map<string, CategoryTag> {
  const size = new Map<string, number>();
  for (const c of categories) size.set(c.groupId, (size.get(c.groupId) ?? 0) + 1);
  return new Map(
    categories.flatMap((c, colorIndex) =>
      (size.get(c.groupId) ?? 0) > 1 ? [[c.id, { label: c.label, colorIndex }] as const] : [],
    ),
  );
}

/**
 * Groupes fusionnés de l'instantané au format `PlayGroup` ; l'option « Jusqu'à la fin » vient de
 * `public_finals.groups` (faux à défaut : l'instantané ne la porte pas).
 */
export function snapshotPlayGroups(categories: Category[], finalsGroups: PlayGroup[] = []): PlayGroup[] {
  return standingsGroups(categories)
    .filter((g) => g.categoryIds.length > 1)
    .map((g) => ({
      id: g.id,
      categoryIds: g.categoryIds,
      finalsMerged: finalsGroups.find((x) => x.id === g.id)?.finalsMerged ?? false,
    }));
}

export type StandingsTableRow = StandingRow & {
  /** Badge de la catégorie de l'équipe (groupe fusionné, sans filtre) ; null sinon. */
  category: CategoryTag | null;
};

export type StandingsTable = {
  groupId: string;
  /** Nom du groupe. */
  label: string;
  rows: StandingsTableRow[];
};

/** Un tableau préliminaire par groupe de l'instantané (groupe absent du classement : tableau vide). */
export function standingsTables(categories: Category[], standings: Record<string, StandingRow[]>): StandingsTable[] {
  const tags = categoryTags(categories);
  return standingsGroups(categories).map((g) => ({
    groupId: g.id,
    label: g.label,
    rows: (standings[g.id] ?? []).map((r) => ({ ...r, category: tags.get(r.categoryId) ?? null })),
  }));
}

export type GroupStandingsView = {
  /** Nom du groupe ; la catégorie quand le tableau est filtré sur elle. */
  label: string;
  /** Lignes affichées : places finales (`finalPlace`, `tied`) quand `final`. */
  rows: (StandingsTableRow & Partial<Pick<FinalStandingRow, "finalPlace" | "tied">>)[];
  /** Classement final d'une unité dont la phase finale est terminée. */
  final: boolean;
  /** Unités de qualification montrées (état de leur phase finale). */
  units: QualificationUnit[];
};

/**
 * Classement affiché d'un groupe de rencontre (spec § 5.3, § 5.4), filtré ou non sur une catégorie :
 * - unités du groupe (`qualificationUnits`, option de fusion lue dans `finals.groups`), celles qui
 *   contiennent la catégorie filtrée ;
 * - le tableau est celui d'une unité quand une seule est montrée (catégorie seule, groupe fusionné
 *   jusqu'à la fin, ou catégorie filtrée d'un groupe en première phase seulement) : final quand sa
 *   phase finale est terminée ;
 * - filtre : rangs renumérotés dans la catégorie (`filterByCategory`) ; après la phase finale d'un
 *   groupe fusionné jusqu'à la fin, lignes filtrées avec les places du groupe (un podium par groupe) ;
 * - badge de catégorie par ligne seulement sans filtre dans un groupe fusionné.
 * Sans fusion : lignes, titre et classement final de la catégorie, comme avant.
 */
export function groupStandingsView(input: {
  group: StandingsGroup;
  rows: StandingRow[];
  filter: string | null;
  categories: Category[];
  finals: PublicFinals | null;
  tieBreakers: TieBreaker[];
}): GroupStandingsView {
  const { group, rows, filter, categories, finals } = input;
  const units = qualificationUnits(categories, snapshotPlayGroups(categories, finals?.groups)).filter(
    (u) => u.groupId === group.id && (filter === null || u.categoryIds.includes(filter)),
  );
  // Unité dont le classement est ce tableau (aucune pour un groupe en première phase seulement, sans filtre).
  const unit = units.length === 1 ? units[0] : null;
  const unitRows = filter && !unit?.isGroup ? filterByCategory(rows, filter) : rows;
  const cat = unit ? finals?.categories.find((x) => x.categoryId === unit.id) : undefined;
  let final =
    finals && cat && finalsState(cat) === "done" ? categoryFinalStandings(unitRows, cat, finals, input.tieBreakers) : null;
  if (final && filter && unit?.isGroup) final = final.filter((r) => r.categoryId === filter);
  const shown: (StandingRow & Partial<Pick<FinalStandingRow, "finalPlace" | "tied">>)[] =
    final ?? (filter ? filterByCategory(rows, filter) : rows);
  const tags = group.categoryIds.length > 1 && !filter ? categoryTags(categories) : null;
  return {
    label: filter ? (categories.find((c) => c.id === filter)?.label ?? group.label) : group.label,
    rows: shown.map((r) => ({ ...r, category: tags?.get(r.categoryId) ?? null })),
    final: final !== null,
    units,
  };
}

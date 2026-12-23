/**
 * Tableaux de classement par groupe de rencontre (spec § 5.3) : un tableau par groupe, titré du nom
 * du groupe (« Mixte + Féminine »), badge de catégorie sur chaque ligne d'un groupe fusionné ;
 * filtre par catégorie qui renumérote les rangs. Fonctions pures, lues par le classement public, la
 * table de marque et l'écran. Sans fusion : un tableau par catégorie, sans badge, comme avant.
 */
import { filterByCategory, type StandingRow, type StandingsSnapshot } from "@/domain/ranking/standings";
import type { PlayGroup } from "@/domain/schedule/groups";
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
  /** Nom du groupe ; la catégorie quand le tableau est filtré sur elle. */
  label: string;
  rows: StandingsTableRow[];
};

/**
 * Un tableau par groupe de l'instantané (groupe absent du classement : tableau vide). Avec
 * `categoryId` : seulement le groupe de cette catégorie, ses lignes, rangs renumérotés dans la
 * catégorie (`filterByCategory`, points inchangés), titre = la catégorie, sans badge.
 */
export function standingsTables(
  categories: Category[],
  standings: Record<string, StandingRow[]>,
  categoryId: string | null = null,
): StandingsTable[] {
  const tags = categoryTags(categories);
  const filtered = categoryId === null ? null : categories.find((c) => c.id === categoryId);
  return standingsGroups(categories)
    .filter((g) => !filtered || g.id === filtered.groupId)
    .map((g) => {
      const rows = standings[g.id] ?? [];
      if (filtered) {
        return {
          groupId: g.id,
          label: filtered.label,
          rows: filterByCategory(rows, filtered.id).map((r) => ({ ...r, category: null })),
        };
      }
      return { groupId: g.id, label: g.label, rows: rows.map((r) => ({ ...r, category: tags.get(r.categoryId) ?? null })) };
    });
}

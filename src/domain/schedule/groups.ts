/**
 * Groupes de rencontre : des catégories qui jouent ensemble au planning
 * (et au classement). Une catégorie hors de tout groupe fusionné forme un
 * groupe seul implicite, d'identifiant celui de la catégorie.
 */
export type PlayGroup = {
  id: string;
  categoryIds: string[];
  /** Fusionné jusqu'à la fin : le groupe est aussi l'unité de qualification. */
  finalsMerged: boolean;
};

/** Groupe d'identifiant `groupId` ; à défaut, groupe seul implicite de la catégorie de même identifiant. */
export function findGroup(groups: PlayGroup[], groupId: string): PlayGroup {
  return groups.find((g) => g.id === groupId) ?? { id: groupId, categoryIds: [groupId], finalsMerged: false };
}

/** Identifiant du groupe d'une catégorie (la catégorie elle-même si elle n'est dans aucun groupe). */
export function groupOf(groups: PlayGroup[], categoryId: string): string {
  return groups.find((g) => g.categoryIds.includes(categoryId))?.id ?? categoryId;
}

/** Unité de qualification : le groupe s'il est fusionné jusqu'à la fin, sinon la catégorie. */
export function unitOf(groups: PlayGroup[], categoryId: string): string {
  const group = groups.find((g) => g.categoryIds.includes(categoryId));
  return group && group.finalsMerged && group.categoryIds.length > 1 ? group.id : categoryId;
}

/**
 * Groupe de rencontre d'une unité de qualification : le groupe lui-même (fusionné jusqu'à la fin),
 * sinon celui de la catégorie.
 */
export function groupOfUnit(groups: PlayGroup[], unitId: string): string {
  return groups.some((g) => g.id === unitId) ? unitId : groupOf(groups, unitId);
}

/** Nom du groupe : libellés de ses catégories joints par « + », dans l'ordre `sortOrder`. */
export function groupLabel(
  group: PlayGroup,
  categories: { id: string; label: string; sortOrder?: number }[],
): string {
  return categories
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => group.categoryIds.includes(c.id))
    .sort((a, b) => (a.c.sortOrder ?? a.index) - (b.c.sortOrder ?? b.index) || a.index - b.index)
    .map(({ c }) => c.label)
    .join(" + ");
}

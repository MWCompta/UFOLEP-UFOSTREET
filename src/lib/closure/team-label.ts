/**
 * Libellé d'une équipe dans les exports de clôture (classeur Résultats, palmarès) : catégorie précisée
 * dans un groupe fusionné (plusieurs catégories), mention « (forfait) ».
 */
export function closureTeamLabel(
  name: string,
  opts: { categoryId: string; unitCategoryIds: string[]; categories: Map<string, string>; forfeit?: boolean },
): string {
  const category = opts.unitCategoryIds.length > 1 ? opts.categories.get(opts.categoryId) : undefined;
  return `${name}${category ? ` (${category})` : ""}${opts.forfeit ? " (forfait)" : ""}`;
}

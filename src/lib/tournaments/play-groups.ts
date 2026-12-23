/**
 * Groupes de rencontre côté interface : composition (page Catégories), noms
 * des groupes, catégories d'une journée, couleur du badge de catégorie.
 * Fonctions pures, testées dans play-groups-editor.test.ts.
 */
import { groupLabel, type PlayGroup } from "@/domain/schedule/groups";
import type { ScheduleDay } from "@/domain/schedule/types";

/** Catégories du tournoi, dans l'ordre `sort_order`. */
export type GroupCategory = { id: string; label: string };

export type GroupAction =
  | { kind: "merge"; categoryIds: string[] }
  | { kind: "split"; groupId: string }
  | { kind: "finals"; groupId: string; merged: boolean };

/** Identifiant provisoire d'un groupe neuf (la base attribue le sien à l'enregistrement). */
const newGroupId = (categoryIds: string[]) => `nouveau:${categoryIds.join("+")}`;

/**
 * Tous les groupes, une catégorie seule formant son groupe (identifiant = celui
 * de la catégorie) ; catégories et groupes dans l'ordre des catégories.
 * Une catégorie inconnue est ignorée.
 */
export function allGroups(categories: GroupCategory[], groups: PlayGroup[]): PlayGroup[] {
  const order = new Map(categories.map((c, i) => [c.id, i]));
  const byOrder = (ids: string[]) => ids.filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
  const out: PlayGroup[] = [];
  const placed = new Set<string>();
  for (const g of groups) {
    const ids = byOrder(g.categoryIds).filter((id) => !placed.has(id));
    if (ids.length === 0) continue;
    ids.forEach((id) => placed.add(id));
    out.push(
      ids.length === 1
        ? { id: ids[0], categoryIds: ids, finalsMerged: false }
        : { id: g.id, categoryIds: ids, finalsMerged: g.finalsMerged },
    );
  }
  for (const c of categories) if (!placed.has(c.id)) out.push({ id: c.id, categoryIds: [c.id], finalsMerged: false });
  return out.sort((a, b) => order.get(a.categoryIds[0])! - order.get(b.categoryIds[0])!);
}

/**
 * Nouvelle composition après une action de la page Catégories (tous les
 * groupes, seuls compris) :
 * - `merge` : les catégories choisies (au moins deux) forment un groupe ; elles
 *   quittent leur groupe précédent, dont le reste est gardé (une catégorie restée
 *   seule redevient un groupe seul). Option « Première phase seulement ».
 * - `split` : chaque catégorie du groupe redevient seule.
 * - `finals` : option de fusion, seulement pour un groupe d'au moins deux catégories.
 */
export function composeGroups(categories: GroupCategory[], groups: PlayGroup[], action: GroupAction): PlayGroup[] {
  const current = allGroups(categories, groups);
  switch (action.kind) {
    case "merge": {
      const known = new Set(categories.map((c) => c.id));
      const chosen = new Set(action.categoryIds.filter((id) => known.has(id)));
      if (chosen.size < 2) return current;
      const ids = categories.map((c) => c.id).filter((id) => chosen.has(id));
      const same = current.find((g) => g.categoryIds.length === ids.length && g.categoryIds.every((id) => chosen.has(id)));
      if (same) return current;
      const rest = current
        .map((g) => ({ ...g, categoryIds: g.categoryIds.filter((id) => !chosen.has(id)) }))
        .filter((g) => g.categoryIds.length > 0);
      return allGroups(categories, [...rest, { id: newGroupId(ids), categoryIds: ids, finalsMerged: false }]);
    }
    case "split":
      return allGroups(
        categories,
        current.filter((g) => g.id !== action.groupId),
      );
    case "finals":
      return current.map((g) =>
        g.id === action.groupId && g.categoryIds.length > 1 ? { ...g, finalsMerged: action.merged } : g,
      );
  }
}

/** Vrai si les deux compositions regroupent les mêmes catégories (options de fusion ignorées). */
export function sameComposition(a: PlayGroup[], b: PlayGroup[]): boolean {
  const key = (gs: PlayGroup[]) =>
    gs
      .map((g) => [...g.categoryIds].sort().join(","))
      .sort()
      .join("|");
  return key(a) === key(b);
}

/**
 * Nom affiché par identifiant : chaque catégorie (son libellé) et chaque groupe
 * fusionné (« Mixte + Féminine »). Pour un groupe seul, identifiant et nom sont
 * ceux de la catégorie.
 */
export function groupNames(categories: GroupCategory[], groups: PlayGroup[]): Map<string, string> {
  const names = new Map(categories.map((c) => [c.id, c.label]));
  for (const g of groups) if (g.categoryIds.length > 1) names.set(g.id, groupLabel(g, categories));
  return names;
}

/** Identifiant du groupe de chaque catégorie (la catégorie elle-même pour un groupe seul). */
export function groupByCategory(groups: PlayGroup[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const g of groups) for (const c of g.categoryIds) map.set(c, g.id);
  return map;
}

/** Catégories d'une journée, présentées par groupe : « Mixte + Féminine, U15 ». */
export function dayCategoriesLabel(categoryIds: string[], categories: GroupCategory[], groups: PlayGroup[]): string {
  const listed = new Set(categoryIds);
  const parts: string[] = [];
  const known = new Set<string>();
  for (const g of allGroups(categories, groups)) {
    const inDay = g.categoryIds.filter((id) => listed.has(id));
    inDay.forEach((id) => known.add(id));
    if (inDay.length > 0) parts.push(groupLabel({ ...g, categoryIds: inDay }, categories));
  }
  for (const id of categoryIds) if (!known.has(id)) parts.push(id);
  return parts.join(", ");
}

/**
 * Journées « une catégorie par jour » construites par groupe : `days` a été
 * construit avec les identifiants de groupe (un par jour) ; chaque journée
 * reçoit toutes les catégories de ses groupes.
 */
export function expandGroupDays(days: ScheduleDay[], categories: GroupCategory[], groups: PlayGroup[]): ScheduleDay[] {
  const all = allGroups(categories, groups);
  return days.map((d) =>
    d.categoryIds === null
      ? d
      : { ...d, categoryIds: d.categoryIds.flatMap((id) => all.find((g) => g.id === id)?.categoryIds ?? [id]) },
  );
}

/** Couleurs des badges de catégorie, lisibles (texte foncé sur fond clair), choisies par rang de `sort_order`. */
const BADGE_CLASSES = [
  "border-sky-700 bg-sky-100 text-sky-900",
  "border-fuchsia-700 bg-fuchsia-100 text-fuchsia-900",
  "border-emerald-700 bg-emerald-100 text-emerald-900",
  "border-amber-700 bg-amber-100 text-amber-900",
  "border-violet-700 bg-violet-100 text-violet-900",
  "border-rose-700 bg-rose-100 text-rose-900",
  "border-teal-700 bg-teal-100 text-teal-900",
  "border-orange-700 bg-orange-100 text-orange-900",
] as const;

/** Classes du badge de la catégorie de rang `index` dans l'ordre `sort_order` (couleur stable). */
export function categoryBadgeClass(index: number): string {
  return BADGE_CLASSES[((index % BADGE_CLASSES.length) + BADGE_CLASSES.length) % BADGE_CLASSES.length];
}

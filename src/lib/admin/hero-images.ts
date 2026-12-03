/** Liste sans `path`, ou null si la photo n'en fait pas partie. */
export function withoutHeroImage(list: readonly string[], path: string): string[] | null {
  return list.includes(path) ? list.filter((p) => p !== path) : null;
}

/** Liste où `path` a échangé sa place avec sa voisine, ou null si le déplacement est impossible. */
export function moveHeroImage(list: readonly string[], path: string, direction: "up" | "down"): string[] | null {
  const from = list.indexOf(path);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= list.length) return null;
  const next = [...list];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Géométrie des graphiques SVG des statistiques (spec module 6b § 6.6) : fonctions pures. */

export type Point = { x: number; y: number };

/**
 * Sommets d'un radar centré en (0, 0) : premier axe en haut, puis sens horaire ; `values` de 0 à 1.
 * Un axe sans valeur (null) donne un point au centre.
 */
export function radarPoints(values: (number | null)[], radius: number): Point[] {
  return values.map((value, i) => {
    if (value === null) return { x: 0, y: 0 };
    const angle = (2 * Math.PI * i) / values.length - Math.PI / 2;
    const r = radius * Math.min(1, Math.max(0, value));
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  });
}

/** Repères entiers et ronds (pas de 1, 2 ou 5 × 10ⁿ) de 0 au premier repère ≥ `max`. */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0];
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

/** Suites de valeurs présentes (avec leur position) : une valeur null interrompt la ligne. */
export function lineSegments(values: (number | null)[]): { index: number; value: number }[][] {
  const segments: { index: number; value: number }[][] = [];
  values.forEach((value, index) => {
    if (value === null) return;
    if (index === 0 || values[index - 1] === null) segments.push([]);
    segments[segments.length - 1].push({ index, value });
  });
  return segments;
}

/**
 * Libellé d'axe sur `maxLines` lignes de `maxChars` caractères au plus ; « … » s'il est tronqué.
 * Coupe entre les mots, ou après un trait d'union (« Sport- » puis « Citoyenneté »).
 */
export function wrapLabel(label: string, maxChars: number, maxLines = 2): string[] {
  const lines: string[] = [];
  for (const word of label.split(/\s+/).filter(Boolean)) {
    // Morceaux d'un mot composé, trait d'union gardé en fin de morceau ; recollés sans espace.
    word.split(/(?<=-)(?=.)/).forEach((part, i) => {
      const sep = i === 0 ? " " : "";
      const last = lines[lines.length - 1];
      const fits = last !== undefined && last.length + sep.length + part.length <= maxChars;
      if (fits) lines[lines.length - 1] = `${last}${sep}${part}`;
      else lines.push(part);
    });
  }
  const cut = lines.length > maxLines;
  return lines.slice(0, maxLines).map((line, i) => {
    const truncated = line.length > maxChars || (cut && i === maxLines - 1);
    return truncated ? `${line.slice(0, maxChars - 1)}…` : line;
  });
}

/** Étiquette de fin de ligne : numéro de la série, « ×N » si N séries y sont ex æquo (la légende les nomme). */
export function endLabel(ids: number[]): string {
  return ids.length === 1 ? String(ids[0]) : `×${ids.length}`;
}

/** Libellé sur une ligne de `maxChars` caractères au plus, « … » compris. */
export function truncateLabel(label: string, maxChars: number): string {
  return label.length > maxChars ? `${label.slice(0, maxChars - 1).trimEnd()}…` : label;
}

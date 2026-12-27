/** Rectangle en coordonnées de la fenêtre (comme `getBoundingClientRect`). */
export type Rect = { top: number; left: number; width: number; height: number };

export type Placement =
  | { mode: "anchored"; top: number; left: number; side: "below" | "above" }
  | { mode: "centered" }
  | { mode: "sheet" };

/** En dessous de cette largeur, la bulle devient une feuille en bas de l'écran. */
const SHEET_BELOW = 640;
/** Marge entre la bulle et le bord de l'écran, et entre la bulle et la cible. */
const MARGIN = 12;

/**
 * Où poser la bulle du didacticiel : feuille en bas sur écran étroit ; centrée sans cible
 * visible (absente, de taille nulle ou hors écran) ; sinon sous la cible si la place suffit,
 * au-dessus sinon, centrée si ni l'un ni l'autre. La bulle ne sort jamais de l'écran.
 */
export function placeBubble(
  target: Rect | null,
  viewport: { width: number; height: number },
  bubble: { width: number; height: number },
): Placement {
  if (viewport.width < SHEET_BELOW) return { mode: "sheet" };
  if (!target || target.width <= 0 || target.height <= 0) return { mode: "centered" };
  const bottom = target.top + target.height;
  const right = target.left + target.width;
  if (bottom <= 0 || target.top >= viewport.height || right <= 0 || target.left >= viewport.width) {
    return { mode: "centered" };
  }

  const centre = target.left + target.width / 2 - bubble.width / 2;
  const left = Math.max(MARGIN, Math.min(centre, viewport.width - bubble.width - MARGIN));

  const below = bottom + MARGIN;
  if (below + bubble.height + MARGIN <= viewport.height) return { mode: "anchored", side: "below", top: below, left };
  const above = target.top - MARGIN - bubble.height;
  if (above >= MARGIN) return { mode: "anchored", side: "above", top: above, left };
  return { mode: "centered" };
}

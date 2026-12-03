import { contrastRatio, type ThemeTokens } from "./tokens";

const MIN_CONTRAST = 4.5;
/** Assombrissement maximal des surfaces pour obtenir le fond gris du site. */
const MAX_PAGE_SHADE = 0.16;

/** Mélange linéaire de deux couleurs `#RRGGBB` (`t` = part de `b`). */
function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) * (1 - t) + ch(b, i) * t));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/**
 * Fond de page (« gris UFOSTREET ») : les surfaces teintées vers la couleur du texte, autant que
 * possible sans descendre sous 4.5:1 pour le texte, le texte discret et la couleur principale.
 * Sans marge possible, on reste sur la couleur des surfaces (déjà validée par `validateTheme`).
 */
export function pageBackground(theme: ThemeTokens): string {
  const { surface, text, muted, primary } = theme.colors;
  const readable = (bg: string) => [text, muted, primary].every((fg) => contrastRatio(fg, bg) >= MIN_CONTRAST);
  for (let shade = MAX_PAGE_SHADE; shade > 0; shade -= 0.02) {
    const candidate = mixHex(surface, text, shade);
    if (readable(candidate)) return candidate;
  }
  return surface.toUpperCase();
}

const fontStack = (family: string) => `"${family}", system-ui, sans-serif`;

/** Variables CSS posées sur le conteneur du dispositif (voir `globals.css`). */
export function themeToCssVars(theme: ThemeTokens): Record<`--${string}`, string> {
  const c = theme.colors;
  return {
    "--color-primary": c.primary,
    "--color-on-primary": c.onPrimary,
    "--color-secondary": c.secondary,
    "--color-on-secondary": c.onSecondary,
    "--color-accent": c.accent,
    "--color-background": c.background,
    "--color-surface": c.surface,
    "--color-text": c.text,
    "--color-muted": c.muted,
    "--color-page": pageBackground(theme),
    "--font-heading": fontStack(theme.fonts.heading),
    "--font-body": fontStack(theme.fonts.body),
  };
}

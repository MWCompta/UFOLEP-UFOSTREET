import type { ThemeTokens } from "./tokens";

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
    "--font-heading": fontStack(theme.fonts.heading),
    "--font-body": fontStack(theme.fonts.body),
  };
}

import { z } from "zod";

export type ThemeTokens = {
  colors: {
    primary: string;
    onPrimary: string;
    secondary: string;
    onSecondary: string;
    accent: string;
    background: string;
    surface: string;
    text: string;
    muted: string;
  };
  /** Familles autohébergées, parmi `THEME_FONTS`. */
  fonts: { heading: ThemeFont; body: ThemeFont };
  /** Chemin dans le bucket `program-assets`. */
  logoPath: string | null;
  /** Photos du bandeau d'accueil (chemins dans le bucket `program-assets`), dans l'ordre d'affichage. */
  heroImages: string[];
  /** Contact affiché dans le bas de page (colonne masquée s'il est vide). */
  contact?: ThemeContact;
};

/** Contact du bas de page, saisi par l'architecte ; chaque champ est facultatif. */
export type ThemeContact = { name?: string; phone?: string; instagram?: string; facebook?: string };

/** Longueur maximale d'un champ du contact. */
export const CONTACT_FIELD_MAX = 120;

/** Nombre maximal de photos d'accueil par dispositif. */
export const HERO_IMAGES_MAX = 6;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "doit être une couleur au format #RRGGBB");

/** Polices autohébergées (paquets @fontsource) : aucune requête vers un tiers. */
export const THEME_FONTS = ["Inter", "Montserrat", "Poppins", "Roboto", "Oswald", "Bebas Neue"] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

const fontName = z.enum(THEME_FONTS, { error: "doit être l'une des polices proposées" });

/** Chemin relatif dans le bucket `program-assets` (ni absolu, ni URL, ni « .. »). */
const assetPath = z
  .string()
  .regex(/^[a-z0-9][a-z0-9/_.-]*$/i, "doit être un chemin relatif simple")
  .refine((p) => !p.includes(".."), "ne peut pas contenir « .. »");

const heroImages = z
  .array(assetPath)
  .max(HERO_IMAGES_MAX, `${HERO_IMAGES_MAX} photos au maximum`)
  .refine((paths) => new Set(paths).size === paths.length, "une photo ne peut figurer qu'une fois")
  // Ancien thème enregistré avant les photos d'accueil : liste vide.
  .default([]);

const contactField = z.string().max(CONTACT_FIELD_MAX, `${CONTACT_FIELD_MAX} caractères au maximum`).optional();

const contact = z
  .object({ name: contactField, phone: contactField, instagram: contactField, facebook: contactField })
  .optional();

export const themeTokensSchema = z.object({
  colors: z.object({
    primary: hexColor,
    onPrimary: hexColor,
    secondary: hexColor,
    onSecondary: hexColor,
    accent: hexColor,
    background: hexColor,
    surface: hexColor,
    text: hexColor,
    muted: hexColor,
  }),
  fonts: z.object({ heading: fontName, body: fontName }),
  logoPath: assetPath.nullable(),
  heroImages,
  contact,
});

// Garde-fou de compilation : le type écrit à la main doit rester identique au schéma.
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const _schemaMatchesType: Equal<z.infer<typeof themeTokensSchema>, ThemeTokens> = true;
void _schemaMatchesType;

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** Rapport de contraste WCAG 2.x entre deux couleurs `#RRGGBB`. */
export function contrastRatio(hexA: string, hexB: string): number {
  const a = luminance(hexA);
  const b = luminance(hexB);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const MIN_CONTRAST = 4.5;

type ColorKey = keyof ThemeTokens["colors"];

/** Fond « papier » du contenu, commun à tous les dispositifs (`--color-paper` de `globals.css`). */
export const PAPER = "#F5F4F0";
/** Texte posé sur la couleur d'accent (bouton de suppression, « En direct », « Prochaine station », repère du plan, pastilles). */
export const ON_ACCENT = "#FFFFFF";

/** Couleur du thème, ou couleur fixe de l'interface (`#RRGGBB`). */
type ContrastColor = ColorKey | { fixed: string };

/**
 * Paires vérifiées. `strict` : ajoutées au module 7, exigées à l'enregistrement par l'architecte
 * seulement ; un thème déjà enregistré qui ne les respecte pas reste utilisé (voir `validateStoredTheme`).
 */
const CONTRAST_CHECKS: ReadonlyArray<{ fg: ContrastColor; bg: ContrastColor; label: string; strict?: true }> = [
  { fg: "text", bg: "background", label: "le texte et le fond" },
  { fg: "text", bg: "surface", label: "le texte et les surfaces" },
  { fg: "text", bg: { fixed: PAPER }, label: "le texte et le fond papier", strict: true },
  { fg: "onPrimary", bg: "primary", label: "le texte sur couleur principale et la couleur principale" },
  { fg: "primary", bg: "background", label: "la couleur principale et le fond" },
  { fg: "primary", bg: "surface", label: "la couleur principale et les surfaces" },
  { fg: "muted", bg: "background", label: "le texte discret et le fond" },
  { fg: "muted", bg: "surface", label: "le texte discret et les surfaces" },
  { fg: "muted", bg: { fixed: PAPER }, label: "le texte discret et le fond papier", strict: true },
  { fg: "onSecondary", bg: "secondary", label: "le texte sur couleur secondaire et la couleur secondaire" },
  // Liens et titres jaunes sur le mur noir (en-tête, bas de page, écran géant).
  { fg: "secondary", bg: "primary", label: "la couleur secondaire et la couleur principale", strict: true },
  // Étiquettes « refusée », avertissements : texte rouge sur fond blanc.
  { fg: "accent", bg: "background", label: "la couleur d'accent et le fond", strict: true },
  { fg: { fixed: ON_ACCENT }, bg: "accent", label: "le texte blanc et la couleur d'accent", strict: true },
];

type ThemeValidation = { ok: true; theme: ThemeTokens } | { ok: false; errors: string[] };

function checkTheme(input: unknown, strict: boolean): ThemeValidation {
  const parsed = themeTokensSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join(".") || "thème"} : ${i.message}`),
    };
  }
  const theme = parsed.data;
  const color = (c: ContrastColor) => (typeof c === "string" ? theme.colors[c] : c.fixed);
  const errors: string[] = [];
  for (const check of CONTRAST_CHECKS) {
    if (check.strict && !strict) continue;
    const ratio = contrastRatio(color(check.fg), color(check.bg));
    if (ratio < MIN_CONTRAST) {
      // Troncature (pas d'arrondi) pour ne jamais afficher « 4.5 » sous le seuil.
      const shown = (Math.floor(ratio * 10) / 10).toFixed(1);
      errors.push(`Contraste insuffisant entre ${check.label} (${shown}:1, minimum ${MIN_CONTRAST}:1)`);
    }
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, theme };
}

/** Validation complète, à l'enregistrement du thème par l'architecte (toutes les paires de contraste). */
export function validateTheme(input: unknown): ThemeValidation {
  return checkTheme(input, true);
}

/**
 * Validation d'un thème déjà enregistré (lecture, envoi du logo ou d'une photo d'accueil) : schéma et
 * paires d'origine seulement, pour ne pas écarter un thème enregistré avant les paires du module 7.
 */
export function validateStoredTheme(input: unknown): ThemeValidation {
  return checkTheme(input, false);
}

/** Thème neutre en attendant la charte graphique ; identique au thème de `supabase/seed.sql`. */
export const PROVISIONAL_UFOSTREET_THEME: ThemeTokens = {
  colors: {
    primary: "#111111",
    onPrimary: "#FFFFFF",
    secondary: "#FFD400",
    onSecondary: "#111111",
    accent: "#E4002B",
    background: "#FFFFFF",
    surface: "#F4F4F4",
    text: "#111111",
    muted: "#4B5563",
  },
  fonts: { heading: "Bebas Neue", body: "Inter" },
  logoPath: null,
  heroImages: [],
};

/** Thème utilisable : l'entrée si elle est valide (`validateStoredTheme`), sinon le thème provisoire. */
export function resolveTheme(input: unknown): ThemeTokens {
  const result = validateStoredTheme(input);
  return result.ok ? result.theme : PROVISIONAL_UFOSTREET_THEME;
}

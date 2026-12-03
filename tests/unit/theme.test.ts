import { describe, expect, it } from "vitest";
import { PROVISIONAL_UFOSTREET_THEME, THEME_FONTS, contrastRatio, resolveTheme, validateTheme } from "@/domain/theme/tokens";
import { pageBackground, themeToCssVars } from "@/domain/theme/css-vars";

const withColors = (c: Partial<typeof PROVISIONAL_UFOSTREET_THEME.colors>) => ({
  ...PROVISIONAL_UFOSTREET_THEME,
  colors: { ...PROVISIONAL_UFOSTREET_THEME.colors, ...c },
});

describe("contrastRatio", () => {
  it("noir sur blanc vaut 21", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 2);
  });
  it("#777777 sur blanc vaut environ 4.48", () => {
    expect(contrastRatio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
  });
  it("est symétrique et insensible à la casse", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 2);
  });
});

describe("validateTheme", () => {
  it("accepte le thème provisoire", () => {
    expect(validateTheme(PROVISIONAL_UFOSTREET_THEME).ok).toBe(true);
  });
  it("refuse une couleur qui n'est pas #RRGGBB", () => {
    const r = validateTheme(withColors({ primary: "red" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.includes("colors.primary"))).toBe(true);
  });
  it("refuse #RGB abrégé", () => {
    expect(validateTheme(withColors({ accent: "#fff" })).ok).toBe(false);
  });
  it("refuse onPrimary = primary pour contraste insuffisant", () => {
    const r = validateTheme(withColors({ onPrimary: PROVISIONAL_UFOSTREET_THEME.colors.primary }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("Contraste insuffisant");
  });
  it("refuse un texte trop proche du fond, avec ratio dans le message", () => {
    const r = validateTheme(withColors({ text: "#777777", background: "#FFFFFF", surface: "#FFFFFF" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/Contraste insuffisant entre le texte et le fond \(4\.4:1, minimum 4\.5:1\)/);
  });
  it.each([
    ["primary", "#FFFFFF", { background: "#FFFFFF", surface: "#F3F4F6" }, "la couleur principale et le fond"],
    ["primary", "#F3F4F6", { background: "#000000", surface: "#F3F4F6", text: "#FFFFFF" }, "la couleur principale et les surfaces"],
    ["muted", "#FFFFFF", { background: "#FFFFFF" }, "le texte discret et le fond"],
    ["muted", "#9CA3AF", { background: "#000000", surface: "#F3F4F6", text: "#FFFFFF" }, "le texte discret et les surfaces"],
  ] as const)("refuse un contraste insuffisant : %s %s", (key, value, extra, label) => {
    const r = validateTheme(withColors({ ...extra, [key]: value }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain(label);
  });
  it.each(THEME_FONTS)("accepte la police %s", (font) => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, fonts: { heading: font, body: font } }).ok).toBe(true);
  });
  it("refuse une police hors liste", () => {
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, fonts: { heading: "Comic Sans", body: "Inter" } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toContain("fonts.heading");
  });
  it("refuse un nom de police dangereux", () => {
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, fonts: { heading: 'x"; } body{', body: "Inter" } });
    expect(r.ok).toBe(false);
  });
  it("refuse un logoPath avec ..", () => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, logoPath: "a/../b.png" }).ok).toBe(false);
  });
  it("accepte un logoPath relatif valide", () => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, logoPath: "ufostreet/logo.png" }).ok).toBe(true);
  });
  it("refuse une entrée non objet", () => {
    expect(validateTheme(null).ok).toBe(false);
  });
  it("accepte jusqu'à 6 photos d'accueil", () => {
    const heroImages = Array.from({ length: 6 }, (_, i) => `ufostreet/hero-${i}.webp`);
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.heroImages).toEqual(heroImages);
  });
  it("refuse plus de 6 photos d'accueil", () => {
    const heroImages = Array.from({ length: 7 }, (_, i) => `ufostreet/hero-${i}.webp`);
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("heroImages");
  });
  it("refuse une photo d'accueil avec ..", () => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages: ["ufostreet/../x.png"] }).ok).toBe(false);
  });
  it("refuse une photo d'accueil en chemin absolu ou URL", () => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages: ["/etc/x.png"] }).ok).toBe(false);
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages: ["https://exemple.fr/x.png"] }).ok).toBe(false);
  });
  it("refuse une photo d'accueil en double", () => {
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, heroImages: ["ufostreet/a.png", "ufostreet/a.png"] });
    expect(r.ok).toBe(false);
  });
});

describe("themeToCssVars", () => {
  const vars = themeToCssVars(PROVISIONAL_UFOSTREET_THEME);
  it("expose les couleurs", () => {
    expect(vars["--color-primary"]).toBe(PROVISIONAL_UFOSTREET_THEME.colors.primary);
    expect(vars["--color-on-secondary"]).toBe(PROVISIONAL_UFOSTREET_THEME.colors.onSecondary);
  });
  it("expose les polices avec repli générique", () => {
    expect(vars["--font-heading"]).toBe('"Bebas Neue", system-ui, sans-serif');
    expect(vars["--font-body"]).toBe('"Inter", system-ui, sans-serif');
  });
});

describe("resolveTheme", () => {
  it("renvoie le thème valide tel quel", () => {
    const theme = { ...PROVISIONAL_UFOSTREET_THEME, fonts: { heading: "Oswald", body: "Roboto" } };
    expect(resolveTheme(theme)).toEqual(theme);
  });
  it("complète un ancien thème sans photos d'accueil par une liste vide", () => {
    const { heroImages: _omit, ...legacy } = PROVISIONAL_UFOSTREET_THEME;
    void _omit;
    const resolved = resolveTheme({ ...legacy, logoPath: "ufostreet/logo.png" });
    expect(resolved.heroImages).toEqual([]);
    expect(resolved.logoPath).toBe("ufostreet/logo.png");
  });
  it("retombe sur le thème provisoire si l'entrée est malveillante ou invalide", () => {
    const evil = withColors({ primary: "red; } body { display:none" });
    expect(resolveTheme(evil)).toBe(PROVISIONAL_UFOSTREET_THEME);
    expect(resolveTheme(undefined)).toBe(PROVISIONAL_UFOSTREET_THEME);
  });
});

describe("themeToCssVars (clés)", () => {
  it("renvoie exactement les 12 variables attendues", () => {
    expect(Object.keys(themeToCssVars(PROVISIONAL_UFOSTREET_THEME)).sort()).toEqual(
      [
        "--color-accent", "--color-background", "--color-muted", "--color-on-primary",
        "--color-on-secondary", "--color-page", "--color-primary", "--color-secondary", "--color-surface",
        "--color-text", "--font-body", "--font-heading",
      ],
    );
  });
});

describe("pageBackground (fond gris du site)", () => {
  const minContrast = (theme: typeof PROVISIONAL_UFOSTREET_THEME, page: string) =>
    Math.min(
      contrastRatio(theme.colors.text, page),
      contrastRatio(theme.colors.muted, page),
      contrastRatio(theme.colors.primary, page),
    );
  it("est un gris plus soutenu que les surfaces pour le thème UFOSTREET", () => {
    const page = pageBackground(PROVISIONAL_UFOSTREET_THEME);
    expect(page).toMatch(/^#[0-9A-F]{6}$/);
    expect(contrastRatio(page, "#FFFFFF")).toBeGreaterThan(contrastRatio(PROVISIONAL_UFOSTREET_THEME.colors.surface, "#FFFFFF"));
  });
  it("garde un contraste d'au moins 4.5 avec le texte, le texte discret et la couleur principale", () => {
    expect(minContrast(PROVISIONAL_UFOSTREET_THEME, pageBackground(PROVISIONAL_UFOSTREET_THEME))).toBeGreaterThanOrEqual(4.5);
  });
  it("reste sur la couleur des surfaces quand assombrir ferait perdre le contraste", () => {
    // Texte discret tout juste lisible sur les surfaces : aucun assombrissement possible.
    const tight = withColors({ surface: "#FFFFFF", background: "#FFFFFF", muted: "#757575" });
    expect(validateTheme(tight).ok).toBe(true);
    const page = pageBackground(tight);
    expect(minContrast(tight, page)).toBeGreaterThanOrEqual(4.5);
  });
  it("garde le contraste sur un thème sombre", () => {
    const dark = withColors({
      background: "#111111", surface: "#1F1F1F", text: "#FFFFFF", muted: "#C4C4C4",
      primary: "#FFD400", onPrimary: "#111111",
    });
    expect(validateTheme(dark).ok).toBe(true);
    expect(minContrast(dark, pageBackground(dark))).toBeGreaterThanOrEqual(4.5);
  });
});

import { describe, expect, it } from "vitest";
import { PROVISIONAL_UFOSTREET_THEME, validateTheme } from "@/domain/theme/tokens";

describe("contact du bas de page dans le thème", () => {
  it("accepte un contact partiel", () => {
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, contact: { phone: "03 83 28 70 28" } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.contact).toEqual({ phone: "03 83 28 70 28" });
  });

  it("accepte un thème sans contact (thème enregistré avant)", () => {
    const r = validateTheme(PROVISIONAL_UFOSTREET_THEME);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.theme.contact).toBeUndefined();
  });

  it("refuse un champ de plus de 120 caractères", () => {
    const r = validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, contact: { name: "a".repeat(121) } });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.some((e) => e.includes("contact.name"))).toBe(true);
  });

  it("accepte exactement 120 caractères", () => {
    expect(validateTheme({ ...PROVISIONAL_UFOSTREET_THEME, contact: { facebook: "a".repeat(120) } }).ok).toBe(true);
  });
});

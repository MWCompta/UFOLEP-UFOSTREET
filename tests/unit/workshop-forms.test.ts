import { describe, expect, it } from "vitest";
import { UFOSTREET_DEFAULT_RULES } from "@/domain/scoring/rules";
import { customActivityFormSchema, customCategoryFormSchema, workshopFormSchema } from "@/lib/tournaments/forms";

const workshop = {
  label: "Défi 1",
  locationLabel: "Terrain A",
  educators: "Léa, Sam",
  durationMinutes: "10",
  rule: UFOSTREET_DEFAULT_RULES.versus,
  inRotation: true,
};

describe("workshopFormSchema", () => {
  it("accepte un atelier valide", () => {
    const r = workshopFormSchema.safeParse(workshop);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.durationMinutes).toBe(10);
  });
  it("refuse une durée hors 1..240", () => {
    expect(workshopFormSchema.safeParse({ ...workshop, durationMinutes: "0" }).success).toBe(false);
    expect(workshopFormSchema.safeParse({ ...workshop, durationMinutes: "241" }).success).toBe(false);
    expect(workshopFormSchema.safeParse({ ...workshop, durationMinutes: "240" }).success).toBe(true);
  });
  it("refuse un libellé vide ou de plus de 80 caractères", () => {
    expect(workshopFormSchema.safeParse({ ...workshop, label: "  " }).success).toBe(false);
    expect(workshopFormSchema.safeParse({ ...workshop, label: "x".repeat(81) }).success).toBe(false);
    expect(workshopFormSchema.safeParse({ ...workshop, label: "x".repeat(80) }).success).toBe(true);
  });
  it("exige l'indication « en rotation » (case cochée ou non)", () => {
    const { inRotation: _omit, ...withoutRotation } = workshop;
    void _omit;
    expect(workshopFormSchema.safeParse(withoutRotation).success).toBe(false);
    const r = workshopFormSchema.safeParse({ ...workshop, inRotation: false });
    expect(r.success && r.data.inRotation).toBe(false);
  });
  it("refuse une règle invalide", () => {
    expect(workshopFormSchema.safeParse({ ...workshop, rule: { type: "versus", win: Number.NaN } }).success).toBe(false);
  });
});

describe("customCategoryFormSchema", () => {
  const cat = { label: "Moins de 10 ans", birthYearMin: "2017", birthYearMax: "2019", genderRule: "any" };
  it("accepte une catégorie valide et des années vides (null)", () => {
    expect(customCategoryFormSchema.safeParse(cat).success).toBe(true);
    const r = customCategoryFormSchema.safeParse({ ...cat, birthYearMin: "", birthYearMax: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.birthYearMin).toBeNull();
  });
  it("refuse des années inversées", () => {
    expect(customCategoryFormSchema.safeParse({ ...cat, birthYearMin: "2019", birthYearMax: "2017" }).success).toBe(false);
  });
  it("refuse une règle de genre inconnue", () => {
    expect(customCategoryFormSchema.safeParse({ ...cat, genderRule: "x" }).success).toBe(false);
  });
});

describe("customActivityFormSchema", () => {
  it("accepte une famille et un nom", () => {
    expect(customActivityFormSchema.safeParse({ familyId: "urban", name: "Parcours", durationMinutes: "10" }).success).toBe(true);
    expect(customActivityFormSchema.safeParse({ familyId: "", name: "Parcours", durationMinutes: "10" }).success).toBe(false);
  });
});

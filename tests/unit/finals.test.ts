import { describe, expect, it } from "vitest";
import {
  DEFAULT_FINALS,
  FINALS_FORMATS,
  FINALS_LABELS,
  finalsConfigSchema,
  qualifiersFor,
} from "@/domain/tournament/finals";

describe("finals", () => {
  it("expose 8 formats et semis par défaut", () => {
    expect(FINALS_FORMATS).toHaveLength(8);
    expect(DEFAULT_FINALS.format).toBe("semis");
    expect(finalsConfigSchema.safeParse(DEFAULT_FINALS).success).toBe(true);
  });
  it("computes qualifiers", () => {
    expect(qualifiersFor({ ...DEFAULT_FINALS }, 16)).toBe(4);
    expect(qualifiersFor({ ...DEFAULT_FINALS, format: "quarters", qualifiers: 8 }, 6)).toBe(6);
    expect(qualifiersFor({ ...DEFAULT_FINALS, format: "final_pool", qualifiers: 6 }, 16)).toBe(6);
    expect(qualifiersFor({ ...DEFAULT_FINALS, format: "none", qualifiers: null }, 16)).toBe(0);
    expect(qualifiersFor({ ...DEFAULT_FINALS, format: "full_bracket", qualifiers: null }, 12)).toBe(12);
  });
  it("refuse final_pool sans qualifiés", () => {
    expect(
      finalsConfigSchema.safeParse({ ...DEFAULT_FINALS, format: "final_pool", qualifiers: null }).success,
    ).toBe(false);
  });
  it("libellé de 'none'", () => {
    expect(FINALS_LABELS.none).toContain("classement");
  });
  it("normalise qualifiers à null pour les formats fixes", () => {
    const r = finalsConfigSchema.parse({ ...DEFAULT_FINALS, format: "quarters", qualifiers: 5 });
    expect(r.qualifiers).toBeNull();
  });
  it("conserve qualifiers (2..64) pour final_pool et custom", () => {
    expect(finalsConfigSchema.parse({ ...DEFAULT_FINALS, format: "custom", qualifiers: 6 }).qualifiers).toBe(6);
    expect(finalsConfigSchema.safeParse({ ...DEFAULT_FINALS, format: "custom", qualifiers: null }).success).toBe(false);
    expect(finalsConfigSchema.safeParse({ ...DEFAULT_FINALS, format: "custom", qualifiers: 65 }).success).toBe(false);
    expect(finalsConfigSchema.safeParse({ ...DEFAULT_FINALS, format: "custom", qualifiers: 1 }).success).toBe(false);
  });
});

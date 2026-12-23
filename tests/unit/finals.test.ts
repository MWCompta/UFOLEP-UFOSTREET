import { describe, expect, it } from "vitest";
import { DEFAULT_FINAL_TEMPLATES } from "@/domain/finals/templates";
import {
  DEFAULT_FINALS,
  FINALS_FORMATS,
  FINALS_LABELS,
  finalsConfigSchema,
  neutralizeFinals,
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
  it("gabarits par défaut : 2 périodes de foot, finale en 4 périodes", () => {
    expect(DEFAULT_FINALS.templates).toEqual(DEFAULT_FINAL_TEMPLATES);
    expect(DEFAULT_FINAL_TEMPLATES.main).toEqual([
      { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
      { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
    ]);
    expect(DEFAULT_FINAL_TEMPLATES.final.map((p) => [p.label, p.minutes, p.mode])).toEqual([
      ["Panna", 3, "winner_point"],
      ["Match urbain surprise", 3, "winner_point"],
      ["Basket 3c3", 6, "score"],
      ["Foot à 5", 6, "score"],
    ]);
  });
  it("une configuration déjà stockée sans templates reçoit les gabarits par défaut", () => {
    const { templates: _omitted, ...old } = DEFAULT_FINALS;
    void _omitted;
    expect(finalsConfigSchema.parse(old).templates).toEqual(DEFAULT_FINAL_TEMPLATES);
    const noQualifiers = finalsConfigSchema.parse({
      ...old,
      format: "quarters",
      qualifiers: 5,
    });
    expect(noQualifiers.qualifiers).toBeNull();
    expect(noQualifiers.templates).toEqual(DEFAULT_FINAL_TEMPLATES);
  });
  it("valide les gabarits : 1 à 6 périodes de 1 à 30 minutes", () => {
    const ok = {
      label: "Panna",
      minutes: 3,
      mode: "winner_point",
      workshopId: null,
    };
    const parse = (final: unknown[]) =>
      finalsConfigSchema.safeParse({
        ...DEFAULT_FINALS,
        templates: { main: [ok], final },
      }).success;
    expect(parse([ok])).toBe(true);
    expect(parse([])).toBe(false);
    expect(parse(Array(7).fill(ok))).toBe(false);
    expect(parse([{ ...ok, minutes: 0 }])).toBe(false);
    expect(parse([{ ...ok, minutes: 31 }])).toBe(false);
    expect(parse([{ ...ok, mode: "autre" }])).toBe(false);
    expect(parse([{ ...ok, label: " " }])).toBe(false);
  });
  it("neutralizeFinals conserve les gabarits", () => {
    const templates = {
      main: [DEFAULT_FINAL_TEMPLATES.final[0]],
      final: [DEFAULT_FINAL_TEMPLATES.final[2]],
    };
    const r = neutralizeFinals({
      ...DEFAULT_FINALS,
      format: "final",
      thirdPlace: true,
      templates,
    });
    expect(r.templates).toEqual(templates);
    expect(r.thirdPlace).toBe(false);
  });
});

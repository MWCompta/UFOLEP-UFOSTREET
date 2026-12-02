import { describe, expect, it } from "vitest";
import { tournamentSlug } from "@/domain/tournament/slug";

describe("tournamentSlug", () => {
  it("construit un slug", () => {
    expect(tournamentSlug("RDV Lunéville !", "2027-04-23", "ab12")).toBe("rdv-luneville-2027-04-23-ab12");
  });
  it("espaces multiples et accents", () => {
    expect(tournamentSlug("  Été   à  Épinal  ", "2027-07-01", "x")).toBe("ete-a-epinal-2027-07-01-x");
  });
  it("longueur ≤ 80 et suffixe conservé", () => {
    const s = tournamentSlug("a".repeat(200), "2027-04-23", "ab12");
    expect(s.length).toBeLessThanOrEqual(80);
    expect(s.endsWith("-2027-04-23-ab12")).toBe(true);
  });
});

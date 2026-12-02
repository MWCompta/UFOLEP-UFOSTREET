import { describe, expect, it } from "vitest";
import { suggestedDistribution } from "@/domain/tournament/distribution";

describe("suggestedDistribution", () => {
  it("ligne exacte", () => {
    expect(suggestedDistribution(16)).toEqual({ classic: 3, citizenship: 2, urban: 2, freestyle: 1, rupture: 4 });
  });
  it("plage 26-32", () => {
    expect(suggestedDistribution(29)).toEqual({ classic: 5, citizenship: 4, urban: 3, freestyle: 1, rupture: 4 });
  });
  it("ligne inférieure la plus proche", () => {
    expect(suggestedDistribution(7)).toEqual(suggestedDistribution(6));
    expect(suggestedDistribution(35)).toEqual(suggestedDistribution(32));
  });
  it("moins de 6 : null", () => {
    expect(suggestedDistribution(5)).toBeNull();
  });
  it("au-delà de 60", () => {
    expect(suggestedDistribution(100)).toEqual(suggestedDistribution(60));
  });
});

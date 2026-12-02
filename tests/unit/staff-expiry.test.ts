import { describe, expect, it } from "vitest";
import { defaultStaffExpiry } from "@/lib/tournaments/staff";

describe("defaultStaffExpiry", () => {
  it("23:59:59 heure d'hiver (UTC+1)", () => {
    expect(defaultStaffExpiry("2027-01-15").toISOString()).toBe("2027-01-15T22:59:59.000Z");
  });
  it("23:59:59 heure d'été (UTC+2)", () => {
    expect(defaultStaffExpiry("2027-06-20").toISOString()).toBe("2027-06-20T21:59:59.000Z");
  });
  it("jour du passage à l'heure d'été (fin mars 2027, 28 mars)", () => {
    expect(defaultStaffExpiry("2027-03-28").toISOString()).toBe("2027-03-28T21:59:59.000Z");
    expect(defaultStaffExpiry("2027-03-27").toISOString()).toBe("2027-03-27T22:59:59.000Z");
  });
  it("jour du passage à l'heure d'hiver (fin octobre 2027, 31 octobre)", () => {
    expect(defaultStaffExpiry("2027-10-31").toISOString()).toBe("2027-10-31T22:59:59.000Z");
    expect(defaultStaffExpiry("2027-10-30").toISOString()).toBe("2027-10-30T21:59:59.000Z");
  });
  it("date invalide : lève une erreur", () => {
    expect(() => defaultStaffExpiry("2027-02-30")).toThrow();
    expect(() => defaultStaffExpiry("pas une date")).toThrow();
  });
});

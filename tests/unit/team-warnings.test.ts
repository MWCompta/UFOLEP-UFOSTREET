import { describe, expect, it } from "vitest";
import {
  playerEditSchema,
  teamWarnings,
  type WarningCategory,
  type WarningPlayer,
} from "@/lib/tournaments/teams";

const today = new Date(2027, 3, 23);
const mixed: WarningCategory = { label: "11-14 ans", birthYearMin: 2013, birthYearMax: 2016, genderRule: "mixed" };
const female: WarningCategory = { label: "15-17 ans féminin", birthYearMin: 2010, birthYearMax: 2012, genderRule: "female" };

const player = (over: Partial<WarningPlayer>): WarningPlayer => ({
  id: "p1",
  birthDate: "2014-06-01",
  gender: "M",
  eligibilityWaiver: null,
  ...over,
});

describe("teamWarnings", () => {
  it("aucune alerte quand tout le monde est éligible", () => {
    expect(teamWarnings([player({}), player({ id: "p2", birthDate: "2013-01-01" })], mixed, today)).toEqual([]);
  });

  it("signale les problèmes par joueur·se", () => {
    const out = teamWarnings([player({ id: "a", birthDate: "2009-05-05" }), player({ id: "b" })], mixed, today);
    expect(out).toEqual([{ playerId: "a", issues: ["BIRTH_YEAR_OUT_OF_RANGE"] }]);
  });

  it("cumule plusieurs problèmes pour un·e même joueur·se", () => {
    const out = teamWarnings([player({ birthDate: "2009-05-05", gender: "M" })], female, today);
    expect(out[0].issues).toEqual(["BIRTH_YEAR_OUT_OF_RANGE", "GENDER_NOT_ALLOWED"]);
  });

  it("ignore les joueur·ses dont l'avertissement a été levé", () => {
    const waived = player({ birthDate: "2009-05-05", eligibilityWaiver: "Accord du comité" });
    expect(teamWarnings([waived], mixed, today)).toEqual([]);
  });

  it("un motif vide ou blanc ne lève pas l'avertissement", () => {
    expect(teamWarnings([player({ birthDate: "2009-05-05", eligibilityWaiver: "  " })], mixed, today)).toHaveLength(1);
  });
});

describe("playerEditSchema", () => {
  const base = {
    lastName: "Durand",
    firstName: "Léa",
    birthDate: "2014-06-01",
    gender: "F",
    streetNumber: "",
    street: "rue des Lilas",
    postalCode: "62000",
    city: "Arras",
    parentalConsent: "on",
    imageConsent: "",
    affiliation: "none",
    licenceNumber: "",
  };
  it("accepte une fiche valide et normalise les valeurs vides", () => {
    const r = playerEditSchema.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.parentalConsent).toBe(true);
      expect(r.data.imageConsent).toBe(false);
    }
  });
  it("exige le numéro de licence pour une licence", () => {
    expect(playerEditSchema.safeParse({ ...base, affiliation: "licence" }).success).toBe(false);
  });
  it("refuse un code postal invalide", () => {
    expect(playerEditSchema.safeParse({ ...base, postalCode: "6200" }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import {
  checkEligibility,
  ELIGIBILITY_MESSAGES,
  type CategoryRule,
} from "@/domain/tournament/eligibility";

const mixed: CategoryRule = { label: "11-14 ans", birthYearMin: 2013, birthYearMax: 2016, genderRule: "mixed" };
const female: CategoryRule = { label: "15-17 ans féminin", birthYearMin: 2010, birthYearMax: 2012, genderRule: "female" };
const any: CategoryRule = { ...mixed, genderRule: "any" };
const today = new Date(2027, 3, 23);

describe("checkEligibility", () => {
  it("bornes de l'année de naissance", () => {
    expect(checkEligibility({ birthDate: "2013-01-01", gender: "M" }, mixed, today)).toEqual([]);
    expect(checkEligibility({ birthDate: "2016-12-31", gender: "F" }, mixed, today)).toEqual([]);
    expect(checkEligibility({ birthDate: "2012-12-31", gender: "M" }, mixed, today)).toEqual(["BIRTH_YEAR_OUT_OF_RANGE"]);
  });
  it("règle de genre féminine", () => {
    expect(checkEligibility({ birthDate: "2011-05-05", gender: null }, female, today)).toEqual(["GENDER_REQUIRED"]);
    expect(checkEligibility({ birthDate: "2011-05-05", gender: "M" }, female, today)).toEqual(["GENDER_NOT_ALLOWED"]);
    expect(checkEligibility({ birthDate: "2011-05-05", gender: "F" }, female, today)).toEqual([]);
  });
  it("date invalide", () => {
    expect(checkEligibility({ birthDate: "2030-01-01", gender: "F" }, mixed, today)).toEqual(["BIRTH_DATE_INVALID"]);
    expect(checkEligibility({ birthDate: "2027-02-30", gender: "F" }, mixed, today)).toEqual(["BIRTH_DATE_INVALID"]);
    expect(checkEligibility({ birthDate: "n'importe", gender: "F" }, mixed, today)).toEqual(["BIRTH_DATE_INVALID"]);
  });
  it("29 février valide seulement les années bissextiles", () => {
    expect(checkEligibility({ birthDate: "2016-02-29", gender: null }, mixed, today)).toEqual([]);
    expect(checkEligibility({ birthDate: "2015-02-29", gender: null }, mixed, today)).toEqual(["BIRTH_DATE_INVALID"]);
  });
  it("catégorie any sans genre", () => {
    expect(checkEligibility({ birthDate: "2014-06-06", gender: null }, any, today)).toEqual([]);
  });
  it("messages pour chaque anomalie", () => {
    for (const m of Object.values(ELIGIBILITY_MESSAGES)) expect(m.length).toBeGreaterThan(0);
  });
});

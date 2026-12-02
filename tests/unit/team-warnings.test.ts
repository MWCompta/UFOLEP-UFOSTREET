import { describe, expect, it } from "vitest";
import {
  bonusPointsSchema,
  buildPlayerUpdate,
  playerEditSchema,
  STATUS_ACTIONS,
  TEAM_STATUSES,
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

describe("buildPlayerUpdate", () => {
  const stored = { street_number: "12", street: "rue des Lilas", postal_code: "62000", city: "Arras" };
  const edited = playerEditSchema.parse({
    lastName: "Durand",
    firstName: "Léa",
    birthDate: "2014-06-01",
    gender: "F",
    streetNumber: "12",
    street: "rue des Lilas",
    postalCode: "62000",
    city: "Arras",
    parentalConsent: "on",
    imageConsent: "",
    affiliation: "none",
    licenceNumber: "",
  });
  it("conserve ban_id quand l'adresse est inchangée", () => {
    expect(buildPlayerUpdate(stored, edited)).not.toHaveProperty("ban_id");
  });
  it.each([
    ["numéro", { streetNumber: "14" }],
    ["voie", { street: "rue Neuve" }],
    ["code postal", { postalCode: "62100" }],
    ["commune", { city: "Lens" }],
  ])("remet ban_id à null quand %s change", (_n, patch) => {
    expect(buildPlayerUpdate(stored, { ...edited, ...patch }).ban_id).toBeNull();
  });
  it("traite un numéro vide comme null stocké", () => {
    const noNumber = { ...stored, street_number: null };
    expect(buildPlayerUpdate(noNumber, { ...edited, streetNumber: "" })).not.toHaveProperty("ban_id");
  });
  it("efface le numéro de licence hors affiliation licence", () => {
    expect(buildPlayerUpdate(stored, { ...edited, licenceNumber: "X1" }).licence_number).toBeNull();
  });
});

describe("STATUS_ACTIONS", () => {
  const targets = (s: (typeof TEAM_STATUSES)[number]) => STATUS_ACTIONS[s].map((a) => a.to);
  it("expose les boutons attendus par statut", () => {
    expect(targets("pending")).toEqual(["confirmed", "rejected", "waitlisted"]);
    expect(targets("confirmed")).toEqual(["present", "forfeit", "waitlisted", "rejected"]);
    expect(targets("waitlisted")).toEqual(["confirmed", "rejected"]);
    expect(targets("rejected")).toEqual(["confirmed", "waitlisted"]);
    expect(targets("present")).toEqual(["forfeit"]);
    expect(targets("forfeit")).toEqual(["confirmed"]);
  });
  it("ne propose jamais le statut courant et reste dans les statuts de set_team_status", () => {
    for (const s of TEAM_STATUSES) {
      expect(targets(s)).not.toContain(s);
      for (const to of targets(s)) expect(TEAM_STATUSES).toContain(to);
    }
  });
});

describe("bonusPointsSchema", () => {
  it("accepte 0 et 100", () => {
    expect(bonusPointsSchema.safeParse("0").success).toBe(true);
    expect(bonusPointsSchema.safeParse("100").success).toBe(true);
  });
  it.each(["101", "-1", "abc", "1.5"])("refuse %s", (v) => {
    expect(bonusPointsSchema.safeParse(v).success).toBe(false);
  });
});

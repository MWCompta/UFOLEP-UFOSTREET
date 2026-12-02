import { describe, expect, it } from "vitest";
import { formatFormInput, formatFormSchema, registrationFormSchema } from "@/lib/tournaments/forms";
import { isoToParisLocal, parisLocalToIso } from "@/lib/tournaments/paris-time";

function fd(entries: [string, string][]) {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

const formatEntries: [string, string][] = [
  ["finalsFormat", "final_pool"],
  ["qualifiers", "6"],
  ["seeding", "ranking"],
  ["thirdPlace", "non"],
  ["placementMatches", "oui"],
  ["tieBreak", "sudden_death"],
  ["ruptures", "2"],
  ["storyChallenge", "oui"],
  ["coachCards", "non"],
  ["forfeitPoints", "0"],
  ["defaultDurationMinutes", "10"],
  ["tieBreakers", "points"],
  ["tieBreakers", "draw"],
];

describe("formatFormSchema", () => {
  it("convertit oui/non en booléens et garde l'ordre de départage", () => {
    const r = formatFormSchema.safeParse(formatFormInput(fd(formatEntries)));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.thirdPlace).toBe(false);
      expect(r.data.placementMatches).toBe(true);
      expect(r.data.coachCards).toBe(false);
      expect(r.data.qualifiers).toBe(6);
      expect(r.data.tieBreakers).toEqual(["points", "draw"]);
    }
  });
  it("refuse un doublon ou un ordre vide", () => {
    const dup = formatEntries.filter(([k]) => k !== "tieBreakers").concat([["tieBreakers", "points"], ["tieBreakers", "points"]]);
    expect(formatFormSchema.safeParse(formatFormInput(fd(dup))).success).toBe(false);
    const none = formatEntries.filter(([k]) => k !== "tieBreakers");
    expect(formatFormSchema.safeParse(formatFormInput(fd(none))).success).toBe(false);
  });
  it("refuse une valeur de case hors oui/non et qualifiés vides => null", () => {
    expect(formatFormSchema.safeParse(formatFormInput(fd(formatEntries.map(([k, v]) => (k === "coachCards" ? [k, "on"] : [k, v]))))).success).toBe(false);
    const r = formatFormSchema.safeParse(formatFormInput(fd(formatEntries.map(([k, v]) => (k === "qualifiers" ? [k, ""] : [k, v])))));
    expect(r.success && r.data.qualifiers).toBeNull();
  });
});

describe("registrationFormSchema", () => {
  const reg = {
    online: "oui",
    closesAt: "2027-04-20T18:00",
    maxTeams: "",
    waitlist: "oui",
    minPlayers: "3",
    maxPlayers: "8",
    requireImageConsent: "non",
    requireAffiliation: "non",
    requireReferentPhone: "oui",
  };
  it("convertit la clôture (heure de Paris) en ISO avec décalage et le plafond vide en null", () => {
    const r = registrationFormSchema.safeParse(reg);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.closesAt).toBe("2027-04-20T16:00:00.000Z");
      expect(r.data.maxTeams).toBeNull();
      expect(r.data.requireImageConsent).toBe(false);
    }
  });
  it("accepte une clôture vide (null) et refuse une date invalide", () => {
    const r = registrationFormSchema.safeParse({ ...reg, closesAt: "" });
    expect(r.success && r.data.closesAt).toBeNull();
    expect(registrationFormSchema.safeParse({ ...reg, closesAt: "demain" }).success).toBe(false);
  });
});

describe("heure de Paris", () => {
  it("gère l'heure d'hiver et d'été", () => {
    expect(parisLocalToIso("2027-01-15T12:00")).toBe("2027-01-15T11:00:00.000Z");
    expect(parisLocalToIso("2027-07-15T12:00")).toBe("2027-07-15T10:00:00.000Z");
  });
  it("aller-retour et valeurs invalides", () => {
    expect(isoToParisLocal("2027-07-15T10:00:00.000Z")).toBe("2027-07-15T12:00");
    expect(isoToParisLocal(null)).toBe("");
    expect(parisLocalToIso("2027-02-31T10:00")).toBeNull();
    expect(parisLocalToIso("2027-03-28T02:30")).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { formatFormInput, formatFormSchema, registrationFormSchema } from "@/lib/tournaments/forms";
import { defaultSettings } from "@/domain/tournament/settings";
import { mergeSettings } from "@/lib/tournaments/merge-settings";
import { COACH_CARDS_TEXT } from "@/domain/tournament/settings";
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
  ["forfeitScore", "3"],
  ["scoringBy", "scorers"],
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

describe("qualifiers selon le format", () => {
  const entries = (fmt: string, q: string) =>
    formatEntries.map(([k, v]) => (k === "finalsFormat" ? [k, fmt] : k === "qualifiers" ? [k, q] : [k, v])) as [string, string][];
  it("ignoré (null, sans erreur) pour un format fixe", () => {
    const r = formatFormSchema.safeParse(formatFormInput(fd(entries("semis", "999"))));
    expect(r.success && r.data.qualifiers).toBeNull();
  });
  it("borné pour poule finale / personnalisé", () => {
    expect(formatFormSchema.safeParse(formatFormInput(fd(entries("custom", "999")))).success).toBe(false);
    expect(formatFormSchema.safeParse(formatFormInput(fd(entries("final_pool", "8")))).success).toBe(true);
  });
});

describe("mergeSettings", () => {
  it("fusionne un onglet dans des réglages valides", () => {
    const r = mergeSettings({ settings: defaultSettings("rdv"), settingsValid: true }, { ruptures: 3 });
    expect(r.ok && r.settings.ruptures).toBe(3);
  });
  it("refuse quand les réglages stockés étaient invalides", () => {
    const r = mergeSettings({ settings: defaultSettings("rdv"), settingsValid: false }, { ruptures: 3 });
    expect(r).toEqual({ ok: false, code: "STORED_SETTINGS_INVALID" });
  });
  it("refuse un résultat invalide", () => {
    const r = mergeSettings({ settings: defaultSettings("rdv"), settingsValid: true }, { ruptures: 99 });
    expect(r).toEqual({ ok: false, code: "INVALID_SETTINGS" });
  });
});

describe("texte des cartes coachs (spec §14)", () => {
  it("précise les points de classement et l'absence d'effet", () => {
    expect(COACH_CARDS_TEXT).toContain("points de classement");
    expect(COACH_CARDS_TEXT).toContain("sans effet en cas de nul ou de défaite");
  });
});

describe("heure de Paris — automne", () => {
  it("heure ambiguë 02:30 le 2027-10-31 : le second passage (heure d'hiver, UTC+1) est retenu", () => {
    expect(parisLocalToIso("2027-10-31T02:30")).toBe("2027-10-31T01:30:00.000Z");
  });
});

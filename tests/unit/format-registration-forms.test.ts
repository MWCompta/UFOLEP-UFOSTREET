import { describe, expect, it } from "vitest";
import { formatFormInput, formatFormSchema, parseFinalTemplates, registrationFormSchema } from "@/lib/tournaments/forms";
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
    const r = mergeSettings({ settings: { ...defaultSettings("rdv"), nationalQualifier: true }, settingsValid: true }, { ruptures: 3 });
    expect(r.ok && r.settings.ruptures).toBe(3);
  });
  it("refuse quand les réglages stockés étaient invalides", () => {
    const r = mergeSettings({ settings: { ...defaultSettings("rdv"), nationalQualifier: true }, settingsValid: false }, { ruptures: 3 });
    expect(r).toEqual({ ok: false, code: "STORED_SETTINGS_INVALID" });
  });
  it("refuse un résultat invalide", () => {
    const r = mergeSettings({ settings: { ...defaultSettings("rdv"), nationalQualifier: true }, settingsValid: true }, { ruptures: 99 });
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

describe("gabarits de la composition des rencontres", () => {
  const row = (key: "main" | "final", i: number, label: string, minutes: string, mode = "score", workshopId = ""): [string, string][] => [
    [`tpl.${key}.${i}.label`, label],
    [`tpl.${key}.${i}.minutes`, minutes],
    [`tpl.${key}.${i}.mode`, mode],
    [`tpl.${key}.${i}.workshopId`, workshopId],
  ];
  const valid: [string, string][] = [
    ...row("main", 0, "Foot à 5", "6"),
    ...row("main", 1, "Panna", "3", "winner_point", "w1"),
    ...row("final", 0, "Basket 3c3", "6"),
  ];

  it("lit les périodes dans l'ordre, atelier vide = aucun", () => {
    const r = parseFinalTemplates(fd(valid));
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.main).toEqual([
        { label: "Foot à 5", minutes: 6, mode: "score", workshopId: null },
        { label: "Panna", minutes: 3, mode: "winner_point", workshopId: "w1" },
      ]);
      expect(r.data.final).toHaveLength(1);
    }
  });

  it("trie par numéro de période, pas par ordre d'envoi", () => {
    const r = parseFinalTemplates(fd([...row("main", 1, "B", "5"), ...row("main", 0, "A", "4"), ...row("final", 0, "F", "6")]));
    expect(r.success && r.data.main.map((p) => p.label)).toEqual(["A", "B"]);
  });

  it("refuse plus de 6 périodes, aucune période, libellé vide, minutes hors 1..30", () => {
    const seven = Array.from({ length: 7 }, (_, i) => row("main", i, `P${i}`, "5")).flat();
    expect(parseFinalTemplates(fd([...seven, ...row("final", 0, "F", "6")])).success).toBe(false);
    const six = Array.from({ length: 6 }, (_, i) => row("main", i, `P${i}`, "5")).flat();
    expect(parseFinalTemplates(fd([...six, ...row("final", 0, "F", "6")])).success).toBe(true);
    expect(parseFinalTemplates(fd(row("main", 0, "A", "6"))).success).toBe(false);
    expect(parseFinalTemplates(fd([...row("main", 0, "  ", "6"), ...row("final", 0, "F", "6")])).success).toBe(false);
    for (const minutes of ["0", "31", "", "x", "2.5"]) {
      expect(parseFinalTemplates(fd([...row("main", 0, "A", minutes), ...row("final", 0, "F", "6")])).success).toBe(false);
    }
    for (const minutes of ["1", "30"]) {
      expect(parseFinalTemplates(fd([...row("main", 0, "A", minutes), ...row("final", 0, "F", "6")])).success).toBe(true);
    }
  });

  it("refuse un mode inconnu", () => {
    expect(parseFinalTemplates(fd([...row("main", 0, "A", "6", "chrono"), ...row("final", 0, "F", "6")])).success).toBe(false);
  });
});

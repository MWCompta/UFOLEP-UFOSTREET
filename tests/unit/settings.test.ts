import { describe, expect, it } from "vitest";
import { defaultSettings, isNationalQualifier, tournamentSettingsSchema } from "@/domain/tournament/settings";

describe("settings", () => {
  it("nationalQualifier : absent des réglages stockés => true, réglages toujours valides", () => {
    const parsed = tournamentSettingsSchema.safeParse(defaultSettings("rdv"));
    expect(parsed.success).toBe(true);
    expect(parsed.data?.nationalQualifier).toBe(true);
    expect(isNationalQualifier(parsed.data!)).toBe(true);
  });
  it("nationalQualifier : false conservé, non booléen refusé ; non fixé par defaultSettings", () => {
    const parsed = tournamentSettingsSchema.parse({ ...defaultSettings("rdv"), nationalQualifier: false });
    expect(parsed.nationalQualifier).toBe(false);
    expect(isNationalQualifier(parsed)).toBe(false);
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), nationalQualifier: "non" }).success).toBe(false);
    expect("nationalQualifier" in defaultSettings("rdv")).toBe(false);
  });
  it("ruptures par défaut", () => {
    expect(defaultSettings("rdv").ruptures).toBe(2);
    expect(defaultSettings("other").ruptures).toBe(2);
    expect(defaultSettings("final_departmental").ruptures).toBe(4);
    expect(defaultSettings("final_regional").ruptures).toBe(4);
  });
  it("les défauts sont valides", () => {
    expect(tournamentSettingsSchema.safeParse(defaultSettings("rdv")).success).toBe(true);
  });
  it("refuse min > max joueurs", () => {
    const s = defaultSettings("rdv");
    s.registration.minPlayers = 9;
    expect(tournamentSettingsSchema.safeParse(s).success).toBe(false);
  });
  it("refuse tieBreakers vide ou doublon", () => {
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), tieBreakers: [] }).success).toBe(false);
    expect(
      tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), tieBreakers: ["points", "points"] }).success,
    ).toBe(false);
  });
  it("durée : 7 accepté, 0 refusé", () => {
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), defaultDurationMinutes: 7 }).success).toBe(true);
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), defaultDurationMinutes: 0 }).success).toBe(false);
  });
  it("durée : plafond 240", () => {
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), defaultDurationMinutes: 240 }).success).toBe(true);
    expect(tournamentSettingsSchema.safeParse({ ...defaultSettings("rdv"), defaultDurationMinutes: 241 }).success).toBe(false);
  });
  it("clôture : ISO avec décalage ou null seulement", () => {
    const withClose = (closesAt: string | null) => {
      const s = defaultSettings("rdv");
      s.registration.closesAt = closesAt;
      return tournamentSettingsSchema.safeParse(s).success;
    };
    expect(withClose(null)).toBe(true);
    expect(withClose("2027-04-20T18:00:00+02:00")).toBe(true);
    expect(withClose("2027-04-20T16:00:00Z")).toBe(true);
    expect(withClose("2027-04-20T18:00")).toBe(false);
    expect(withClose("demain")).toBe(false);
  });
  it("configured : défaut false pour d'anciennes lignes", () => {
    const { configured: _omit, ...legacy } = defaultSettings("rdv");
    void _omit;
    const r = tournamentSettingsSchema.safeParse(legacy);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.configured).toEqual({ format: false, registration: false });
  });
  it("forfeitScore et scoringBy : défauts pour un objet ancien, bornes", () => {
    const old: Record<string, unknown> = { ...defaultSettings("rdv") };
    delete old.forfeitScore;
    delete old.scoringBy;
    const parsed = tournamentSettingsSchema.parse(old);
    expect(parsed.forfeitScore).toBe(3);
    expect(parsed.scoringBy).toBe("scorers");
    expect(tournamentSettingsSchema.safeParse({ ...old, forfeitScore: 50 }).success).toBe(true);
    expect(tournamentSettingsSchema.safeParse({ ...old, forfeitScore: 51 }).success).toBe(false);
    expect(tournamentSettingsSchema.safeParse({ ...old, scoringBy: "nobody" }).success).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { defaultSettings, tournamentSettingsSchema } from "@/domain/tournament/settings";

describe("settings", () => {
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
});

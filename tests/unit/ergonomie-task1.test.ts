import { describe, expect, it } from "vitest";
import { EVENT_TYPE_OPTIONS } from "@/app/espace/tournois/event-types";
import { FINALS_FORMATS, finalsFieldState } from "@/domain/tournament/finals";
import { defaultSettings } from "@/domain/tournament/settings";
import { applyDurationSchema } from "@/lib/tournaments/forms";
import { STAFF_ROLES, STAFF_ROLE_DESCRIPTIONS } from "@/lib/tournaments/staff";

describe("ergonomie (module 2 bis, tâche 1)", () => {
  it("minimum de joueur·ses par défaut : 5", () => {
    expect(defaultSettings("rdv").registration.minPlayers).toBe(5);
  });
  it("libellé du type rdv", () => {
    expect(EVENT_TYPE_OPTIONS.find(([v]) => v === "rdv")?.[1]).toBe("Événement UFOSTREET");
  });
  it("une description par rôle staff", () => {
    for (const r of STAFF_ROLES) expect(STAFF_ROLE_DESCRIPTIONS[r].length).toBeGreaterThan(10);
  });
  it("état des champs de la phase finale selon le format", () => {
    const state = (f: (typeof FINALS_FORMATS)[number]) => finalsFieldState(f);
    expect(state("none")).toEqual({ qualifiers: false, thirdPlace: false, placementMatches: false, seeding: false, tieBreak: false });
    expect(state("final")).toEqual({ qualifiers: false, thirdPlace: false, placementMatches: false, seeding: true, tieBreak: true });
    expect(state("semis")).toMatchObject({ qualifiers: false, thirdPlace: true, placementMatches: false });
    expect(state("quarters")).toMatchObject({ qualifiers: false, thirdPlace: true, placementMatches: true });
    expect(state("full_bracket")).toMatchObject({ qualifiers: false, thirdPlace: false, placementMatches: false });
    expect(state("placement_all")).toMatchObject({ qualifiers: false, thirdPlace: false, placementMatches: false });
    expect(state("final_pool")).toMatchObject({ qualifiers: true, thirdPlace: false, placementMatches: false });
    expect(state("custom")).toMatchObject({ qualifiers: true, thirdPlace: false, placementMatches: false });
  });
  it("« appliquer à tous » : 1 à 240 minutes", () => {
    expect(applyDurationSchema.safeParse({ durationMinutes: "15" }).success).toBe(true);
    expect(applyDurationSchema.safeParse({ durationMinutes: "1" }).success).toBe(true);
    expect(applyDurationSchema.safeParse({ durationMinutes: "240" }).success).toBe(true);
    expect(applyDurationSchema.safeParse({ durationMinutes: "0" }).success).toBe(false);
    expect(applyDurationSchema.safeParse({ durationMinutes: "241" }).success).toBe(false);
    expect(applyDurationSchema.safeParse({ durationMinutes: "x" }).success).toBe(false);
  });
});

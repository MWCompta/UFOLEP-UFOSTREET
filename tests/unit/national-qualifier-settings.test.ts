import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: vi.fn() }));

import { defaultSettings } from "@/domain/tournament/settings";
import { toTournamentRow } from "@/lib/tournaments/access";
import { mergeSettings } from "@/lib/tournaments/merge-settings";

const raw = (settings: unknown) => ({ id: "t1", event_type: "rdv", status: "finished", settings, finals: {} });

describe("toTournamentRow : option « tournoi qualifiant »", () => {
  it("réglages stockés sans la clé (tournoi existant) : qualifiant, réglages valides", () => {
    const row = toTournamentRow(raw(defaultSettings("rdv")));
    expect(row.settingsValid).toBe(true);
    expect(row.settings.nationalQualifier).toBe(true);
  });
  it("réglage « non » conservé", () => {
    const row = toTournamentRow(raw({ ...defaultSettings("rdv"), nationalQualifier: false }));
    expect(row.settingsValid).toBe(true);
    expect(row.settings.nationalQualifier).toBe(false);
  });
  it("réglages illisibles : repli qualifiant", () => {
    const row = toTournamentRow(raw({ nope: 1 }));
    expect(row.settingsValid).toBe(false);
    expect(row.settings.nationalQualifier).toBe(true);
  });
  it("réglages illisibles mais « non » explicite : « non » conservé (pas de repli silencieux)", () => {
    const row = toTournamentRow(raw({ nope: 1, nationalQualifier: false }));
    expect(row.settingsValid).toBe(false);
    expect(row.settings.nationalQualifier).toBe(false);
  });
  it("réglages absents (null) : repli qualifiant", () => {
    expect(toTournamentRow(raw(null)).settings.nationalQualifier).toBe(true);
  });
  it("mergeSettings : seule la clé change", () => {
    const row = toTournamentRow(raw({ ...defaultSettings("rdv"), ruptures: 3 }));
    const merged = mergeSettings(row, { nationalQualifier: false });
    expect(merged).toEqual({ ok: true, settings: { ...row.settings, nationalQualifier: false } });
  });
});

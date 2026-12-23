import { describe, expect, it } from "vitest";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";
import { standingsSnapshot } from "@/lib/results/public-standings";
import { fullPublishedScheduleSchema } from "@/lib/results/schemas";
import { publishedDays, publishedScheduleSchema } from "@/lib/schedule/published";

const team = (n: number): TeamRef => ({ id: `t${n}`, number: n, name: `Équipe ${n}`, categoryId: "c1", groupId: "c1", status: "confirmed" });
const workshop = (i: number): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: `Terrain ${i}`,
  ruleType: "ranking",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});

const draft: ScheduleDraft = {
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 12,
  days: [{ dayIndex: 1, date: "2026-12-05", startTime: "09:30", targetEndTime: null, roundCount: 2, categoryIds: null }],
  breaks: [{ dayIndex: 1, afterRound: 1, kind: "pause", label: "Pause", minutes: 10, sortOrder: 0 }],
  matches: [
    { phase: "rotation", round: 1, workshopId: "w2", groupId: "c1", teams: [{ teamId: "t3", position: 1 }, { teamId: "t4", position: 2 }] },
    { phase: "rotation", round: 1, workshopId: "w1", groupId: "c1", teams: [{ teamId: "t2", position: 2 }, { teamId: "t1", position: 1 }] },
    { phase: "rotation", round: 2, workshopId: "w1", groupId: "c1", teams: [{ teamId: "t1", position: 1 }, { teamId: "t3", position: 2 }] },
  ],
};

const published = {
  version: 2,
  publishedAt: "2026-12-04T10:00:00+00:00",
  snapshot: buildSnapshot(draft, {
    tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-12-05", endsOn: "2026-12-05" },
    teams: [1, 2, 3, 4].map(team),
    workshops: [workshop(1), workshop(2)],
    categories: [{ id: "c1", label: "U13" }],
    groups: [],
    generatedAt: "2026-12-04T10:00:00.000Z",
  }),
};

describe("publishedDays", () => {
  it("lit l'instantané produit par buildSnapshot et le range par jour, tours et pauses dans l'ordre", () => {
    const parsed = publishedScheduleSchema.parse(published);
    const [day] = publishedDays(parsed.snapshot, null);
    expect(day.date).toBe("2026-12-05");
    expect(day.entries.map((e) => e.kind)).toEqual(["round", "pause", "round"]);
    expect(day.entries[0].matches.map((m) => m.workshopLabel)).toEqual(["Atelier 1", "Atelier 2"]);
    expect(day.entries[0].matches[0].teams.map((t) => t.label)).toEqual(["n° 1 Équipe 1", "n° 2 Équipe 2"]);
    expect(day.entries[0].matches[0].categoryLabel).toBe("U13");
  });

  it("filtré par atelier : chaque tour ne garde que la rencontre de cet atelier", () => {
    const parsed = publishedScheduleSchema.parse(published);
    const [day] = publishedDays(parsed.snapshot, "w2");
    expect(day.entries[0].matches.map((m) => m.workshopLabel)).toEqual(["Atelier 2"]);
    expect(day.entries[2].matches).toEqual([]);
  });

  it("refuse un instantané illisible", () => {
    expect(publishedScheduleSchema.safeParse({ version: 1, publishedAt: "x", snapshot: {} }).success).toBe(false);
  });
});

describe("fromRound (équipe ajoutée en cours de tournoi)", () => {
  const snapshot = buildSnapshot(draft, {
    tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-12-05", endsOn: "2026-12-05" },
    teams: [1, 2, 3, 4].map((n) => (n === 3 ? { ...team(n), fromRound: 2 } : team(n))),
    workshops: [workshop(1), workshop(2)],
    categories: [{ id: "c1", label: "U13" }],
    groups: [],
    generatedAt: "2026-12-04T10:00:00.000Z",
  });
  const fromRounds = (teams: { teamId: string; fromRound?: number }[]) =>
    Object.fromEntries(teams.filter((t) => "fromRound" in t).map((t) => [t.teamId, t.fromRound]));

  it("est recopié par buildSnapshot, seulement pour les équipes concernées", () => {
    expect(fromRounds(snapshot.teams)).toEqual({ t3: 2 });
  });

  it("arrive jusqu'au classement public et à celui de la table", () => {
    const parsed = publishedScheduleSchema.parse({ ...published, snapshot });
    expect(fromRounds(standingsSnapshot(parsed.snapshot).teams)).toEqual({ t3: 2 });
    const full = fullPublishedScheduleSchema.parse({ ...published, snapshot });
    expect(fromRounds(full.snapshot.teams)).toEqual({ t3: 2 });
  });
});

describe("absentRounds (équipe partie puis revenue)", () => {
  const snapshot = buildSnapshot(draft, {
    tournament: { id: "x", name: "T", slug: "t", startsOn: "2026-12-05", endsOn: "2026-12-05" },
    teams: [1, 2, 3, 4].map((n) => (n === 2 ? { ...team(n), absentRounds: [[2, null]] as [number, number | null][] } : team(n))),
    workshops: [workshop(1), workshop(2)],
    categories: [{ id: "c1", label: "U13" }],
    groups: [],
    generatedAt: "2026-12-04T10:00:00.000Z",
  });
  const absences = (teams: { teamId: string; absentRounds?: [number, number | null][] }[]) =>
    Object.fromEntries(teams.filter((t) => "absentRounds" in t).map((t) => [t.teamId, t.absentRounds]));

  it("est recopié par buildSnapshot, seulement pour les équipes concernées", () => {
    expect(absences(snapshot.teams)).toEqual({ t2: [[2, null]] });
  });

  it("arrive jusqu'au classement public et à celui de la table ; reste facultatif", () => {
    const parsed = publishedScheduleSchema.parse({ ...published, snapshot });
    expect(absences(standingsSnapshot(parsed.snapshot).teams)).toEqual({ t2: [[2, null]] });
    const full = fullPublishedScheduleSchema.parse({ ...published, snapshot });
    expect(absences(full.snapshot.teams)).toEqual({ t2: [[2, null]] });
    expect(absences(publishedScheduleSchema.parse(published).snapshot.teams)).toEqual({});
  });
});

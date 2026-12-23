import { describe, expect, it } from "vitest";
import {
  buildSnapshot,
  SNAPSHOT_KEYS,
  type SnapshotContext,
} from "@/domain/schedule/snapshot";
import type {
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const team = (n: number, status = "confirmed", categoryId = "c1"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status,
});

const workshop = (i: number, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: `Terrain ${i}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});

function draft(): ScheduleDraft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 7 },
    roundMinutes: 12,
    days: [
      {
        dayIndex: 1,
        date: "2026-06-20",
        startTime: "13:30",
        targetEndTime: "17:00",
        roundCount: 2,
        categoryIds: null,
      },
    ],
    breaks: [
      {
        dayIndex: 1,
        afterRound: 1,
        kind: "rupture",
        label: "Talent",
        minutes: 20,
        workshopId: "wr",
        ruptureFormat: "passages",
        sortOrder: 0,
      },
    ],
    matches: [
      {
        phase: "rotation",
        round: 1,
        workshopId: "w1",
        groupId: "c1",
        teams: [
          { teamId: "t1", position: 1 },
          { teamId: "t2", position: 2 },
        ],
      },
      {
        phase: "rotation",
        round: 2,
        workshopId: "w2",
        groupId: "c1",
        teams: [
          { teamId: "t2", position: 1 },
          { teamId: "t1", position: 2 },
        ],
      },
      {
        phase: "rupture",
        breakIndex: 0,
        workshopId: "wr",
        groupId: "c1",
        teams: [
          { teamId: "t2", position: 1, plannedAt: "2026-06-20T13:42:00+02:00" },
          { teamId: "t1", position: 2, plannedAt: "2026-06-20T13:52:00+02:00" },
        ],
      },
    ],
  };
}

function ctx(over: Partial<SnapshotContext> = {}): SnapshotContext {
  return {
    tournament: {
      id: "tour",
      name: "Tournoi de Lunéville",
      slug: "luneville",
      startsOn: "2026-06-20",
      endsOn: "2026-06-20",
    },
    teams: [team(1), team(2), team(3, "rejected"), team(4, "waitlisted")],
    workshops: [
      workshop(1),
      workshop(2, { ruleType: "ranking" }),
      workshop(9, { label: "Talent UFO STREET", inRotation: false, isRupture: true }),
    ].map((w) => (w.id === "w9" ? { ...w, id: "wr" } : w)),
    categories: [
      { id: "c1", label: "11-14 ans" },
      { id: "c2", label: "15-17 ans" },
    ],
    groups: [],
    generatedAt: "2026-06-01T10:00:00.000Z",
    ...over,
  };
}

/** Toutes les clés d'objet, à toute profondeur. */
function allKeys(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      allKeys(v, out);
    }
  return out;
}

describe("buildSnapshot", () => {
  it("n'utilise que les clés de premier niveau autorisées par publish_schedule", () => {
    const snap = buildSnapshot(draft(), ctx());
    for (const key of Object.keys(snap)) expect(SNAPSHOT_KEYS).toContain(key);
  });

  it("ne contient aucune donnée de joueur·se ni d'éducateur·rice", () => {
    const keys = allKeys(buildSnapshot(draft(), ctx()));
    for (const forbidden of [
      "players",
      "player",
      "firstName",
      "lastName",
      "birthDate",
      "gender",
      "email",
      "phone",
      "referent",
      "educators",
      "organization",
    ])
      expect(keys.has(forbidden)).toBe(false);
  });

  it("donne les horaires Europe/Paris des tours, des blocs et des rencontres", () => {
    const snap = buildSnapshot(draft(), ctx());
    expect(snap.rounds).toEqual([
      { round: 1, dayIndex: 1, start: "2026-06-20T13:30:00+02:00", end: "2026-06-20T13:42:00+02:00" },
      { round: 2, dayIndex: 1, start: "2026-06-20T14:02:00+02:00", end: "2026-06-20T14:14:00+02:00" },
    ]);
    expect(snap.breaks).toEqual([
      expect.objectContaining({
        breakIndex: 0,
        kind: "rupture",
        label: "Talent",
        workshopId: "wr",
        ruptureFormat: "passages",
        start: "2026-06-20T13:42:00+02:00",
        end: "2026-06-20T14:02:00+02:00",
      }),
    ]);
    expect(snap.timeline.map((e) => e.start)).toEqual([
      "2026-06-20T13:30:00+02:00",
      "2026-06-20T13:42:00+02:00",
      "2026-06-20T14:02:00+02:00",
    ]);
    const [m1, , rupture] = snap.matches;
    expect(m1).toMatchObject({ start: "2026-06-20T13:30:00+02:00", end: "2026-06-20T13:42:00+02:00" });
    expect(rupture.teams.map((t) => t.plannedAt)).toEqual([
      "2026-06-20T13:42:00+02:00",
      "2026-06-20T13:52:00+02:00",
    ]);
    expect(snap.days[0]).toMatchObject({ date: "2026-06-20", startTime: "13:30", targetEndTime: "17:00" });
  });

  it("décrit les rencontres avec numéros et noms d'équipes, ateliers, terrains et catégories", () => {
    const snap = buildSnapshot(draft(), ctx());
    expect(snap.matches[0]).toMatchObject({
      phase: "rotation",
      round: 1,
      workshopId: "w1",
      workshopLabel: "Atelier 1",
      locationLabel: "Terrain 1",
      categoryId: "c1",
      categoryLabel: "11-14 ans",
      teams: [
        { teamId: "t1", position: 1, number: 1, name: "Équipe 1" },
        { teamId: "t2", position: 2, number: 2, name: "Équipe 2" },
      ],
    });
    expect(snap.matches[2]).toMatchObject({ phase: "rupture", breakIndex: 0, workshopLabel: "Talent UFO STREET" });
  });

  it("ne liste que les équipes au planning (jamais une équipe refusée ou en attente)", () => {
    const snap = buildSnapshot(draft(), ctx());
    expect(snap.teams).toEqual([
      { teamId: "t1", number: 1, name: "Équipe 1", categoryId: "c1" },
      { teamId: "t2", number: 2, name: "Équipe 2", categoryId: "c1" },
    ]);
    const ids = JSON.stringify(snap);
    expect(ids).not.toContain('"t3"');
    expect(ids).not.toContain('"t4"');
  });

  it("ne garde que les ateliers et catégories utiles, et les métadonnées du tournoi", () => {
    const snap = buildSnapshot(draft(), ctx());
    expect(snap.workshops.map((w) => w.id).sort()).toEqual(["w1", "w2", "wr"]);
    expect(snap.workshops[0]).toEqual({
      id: "w1",
      label: "Atelier 1",
      locationLabel: "Terrain 1",
      ruleType: "versus",
      durationMinutes: 10,
      inRotation: true,
    });
    expect(snap.categories).toEqual([{ id: "c1", label: "11-14 ans", groupId: "c1" }]);
    expect(snap.tournament).toEqual({
      id: "tour",
      name: "Tournoi de Lunéville",
      slug: "luneville",
      startsOn: "2026-06-20",
      endsOn: "2026-06-20",
    });
    expect(snap.generatedAt).toBe("2026-06-01T10:00:00.000Z");
    expect(snap.settings).toEqual({ scenario: "single_day", oddTeamMode: "bye", roundMinutes: 12 });
  });

  it("est sérialisable en JSON sans perte (pas de undefined)", () => {
    const snap = buildSnapshot(draft(), ctx());
    expect(JSON.parse(JSON.stringify(snap))).toStrictEqual(snap);
  });
});

import { buildSnapshot } from "@/domain/schedule/snapshot";
import type { ScheduleDraft, TeamRef, WorkshopRef } from "@/domain/schedule/types";

const team = (n: number, categoryId: string): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status: "confirmed",
});
const workshop = (id: string, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id,
  label: `Atelier ${id}`,
  locationLabel: `Terrain ${id}`,
  ruleType: "versus",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});
const pt = (n: number, position: number) => ({ teamId: `t${n}`, position });
const rot = (round: number, workshopId: string, categoryId: string, a: number, b: number) => ({
  phase: "rotation" as const,
  round,
  workshopId,
  groupId: categoryId,
  teams: [pt(a, 1), pt(b, 2)],
});

/**
 * Jour 1 (2026-06-20) : tours 1 à 3 de 10 min dès 09:00, puis bloc rupture
 * « Duels » de 20 min (09:30-09:50). Jour 2 (2026-06-21) : tours 4 et 5 dès 09:00.
 * cA : 4 équipes (t1-t4) sur w1/w2, jamais de repos.
 * cB : 5 équipes (t5-t9), mode bye : repos t9 (T1), t8 (T2), t6 (T3), t5 (T4), t9 (T5).
 * cC : 2 équipes (t10-t11) qui ne jouent qu'au tour 4.
 */
export const draft: ScheduleDraft = {
  settings: { scenario: "split_two_days", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 10,
  days: [
    { dayIndex: 1, date: "2026-06-20", startTime: "09:00", targetEndTime: null, roundCount: 3, categoryIds: null },
    { dayIndex: 2, date: "2026-06-21", startTime: "09:00", targetEndTime: null, roundCount: 2, categoryIds: null },
  ],
  breaks: [
    {
      dayIndex: 1,
      afterRound: 3,
      kind: "rupture",
      label: "Duels",
      minutes: 20,
      workshopId: "wr",
      ruptureFormat: "duels",
      sortOrder: 0,
    },
  ],
  matches: [
    rot(1, "w1", "cA", 1, 2),
    rot(1, "w2", "cA", 3, 4),
    rot(2, "w1", "cA", 3, 1),
    rot(2, "w2", "cA", 2, 4),
    rot(3, "w1", "cA", 1, 4),
    rot(3, "w2", "cA", 2, 3),
    rot(1, "w3", "cB", 5, 6),
    rot(1, "w4", "cB", 7, 8),
    rot(2, "w3", "cB", 9, 5),
    rot(2, "w4", "cB", 6, 7),
    rot(3, "w3", "cB", 8, 9),
    rot(3, "w4", "cB", 5, 7),
    rot(4, "w3", "cB", 6, 8),
    rot(4, "w4", "cB", 9, 7),
    rot(5, "w3", "cB", 5, 6),
    rot(5, "w4", "cB", 7, 8),
    rot(4, "w1", "cC", 10, 11),
    { phase: "rupture", breakIndex: 0, workshopId: "wr", groupId: "cA", teams: [pt(1, 1), pt(4, 2)] },
  ],
};

export const snapshot = buildSnapshot(draft, {
  tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2026-06-20", endsOn: "2026-06-21" },
  teams: [
    ...[1, 2, 3, 4].map((n) => team(n, "cA")),
    ...[5, 6, 7, 8, 9].map((n) => team(n, "cB")),
    ...[10, 11].map((n) => team(n, "cC")),
  ],
  workshops: [
    workshop("w1"),
    workshop("w2"),
    workshop("w3"),
    workshop("w4"),
    workshop("wr", { inRotation: false, isRupture: true }),
  ],
  categories: [
    { id: "cA", label: "11-14 ans" },
    { id: "cB", label: "15-17 ans" },
    { id: "cC", label: "Adultes" },
  ],
  groups: [],
  generatedAt: "2026-06-14T07:00:00.000Z",
});

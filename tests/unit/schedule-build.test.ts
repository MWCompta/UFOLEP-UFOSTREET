import { describe, expect, it } from "vitest";
import {
  defaultBreaks,
  generateSchedule,
  normalizeBreaks,
  normalizeBreaksWithOrder,
  rebuildRuptures,
  ruptureOverruns,
  schedulableTeams,
  setDayRoundCount,
} from "@/lib/schedule/build";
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
  status,
});

const workshop = (i: number, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: "",
  ruleType: "ranking",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});

const rupture = (id: string, format: WorkshopRef["ruptureFormat"]): WorkshopRef =>
  workshop(0, { id, label: id, inRotation: false, isRupture: true, ruptureFormat: format, durationMinutes: 20 });

function draft(over: Partial<ScheduleDraft> = {}): ScheduleDraft {
  return {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 3 },
    roundMinutes: 12,
    days: [
      { dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 3, categoryIds: null },
    ],
    breaks: [],
    matches: [],
    ...over,
  };
}

describe("schedulableTeams", () => {
  const teams = [
    team(1, "confirmed"),
    team(2, "present"),
    team(3, "forfeit"),
    team(4, "forfeit"),
    team(5, "pending"),
    team(6, "rejected"),
    team(7, "waitlisted"),
  ];

  it("garde les équipes confirmées et présentes", () => {
    expect(schedulableTeams(teams, null).map((t) => t.id)).toEqual(["t1", "t2"]);
  });

  it("garde une équipe forfait déjà au planning", () => {
    const saved = draft({
      matches: [
        {
          phase: "rotation",
          round: 1,
          workshopId: "w1",
          categoryId: "c1",
          teams: [
            { teamId: "t1", position: 1 },
            { teamId: "t3", position: 2 },
          ],
        },
      ],
    });
    expect(schedulableTeams(teams, saved).map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
  });
});

describe("defaultBreaks", () => {
  const workshops = [workshop(1), rupture("r-duels", "duels"), rupture("r-pass", "passages"), rupture("r-tog", "together")];

  it("répartit les ruptures demandées dans la rotation avec leur format par défaut, et ajoute le 11 Story", () => {
    const days = draft({ days: [{ ...draft().days[0], roundCount: 9 }] }).days;
    const breaks = defaultBreaks({ days, workshops, ruptures: 2, storyChallenge: true });
    expect(breaks).toEqual([
      expect.objectContaining({ dayIndex: 1, afterRound: 0, kind: "story", minutes: 0 }),
      expect.objectContaining({ dayIndex: 1, afterRound: 3, kind: "rupture", workshopId: "r-duels", ruptureFormat: "duels", minutes: 20, label: "r-duels" }),
      expect.objectContaining({ dayIndex: 1, afterRound: 6, kind: "rupture", workshopId: "r-pass", ruptureFormat: "passages" }),
    ]);
    expect(new Set(breaks.map((b) => b.sortOrder)).size).toBe(breaks.length);
  });

  it("n'ajoute pas plus de ruptures que d'ateliers de rupture, ni de 11 Story s'il est désactivé", () => {
    const breaks = defaultBreaks({ days: draft().days, workshops: [workshop(1), rupture("r", "free")], ruptures: 4, storyChallenge: false });
    expect(breaks.map((b) => b.workshopId)).toEqual(["r"]);
  });

  it("place les ruptures le jour 2 quand la rotation se joue le jour 1 (scénario temps forts)", () => {
    const days = [
      { ...draft().days[0], roundCount: 8 },
      { dayIndex: 2, date: "2026-06-21", startTime: "09:30", targetEndTime: null, roundCount: 0, categoryIds: null },
    ];
    const breaks = defaultBreaks({ days, workshops, ruptures: 2, storyChallenge: false, scenario: "rotation_then_finals" });
    expect(breaks.map((b) => [b.dayIndex, b.afterRound])).toEqual([
      [2, 8],
      [2, 8],
    ]);
  });
});

describe("generateSchedule", () => {
  const teams = [1, 2, 3, 4, 5, 6].map((n) => team(n));
  const workshops = [workshop(1), workshop(2), workshop(3), rupture("r-duels", "duels"), rupture("r-pass", "passages")];

  it("génère la rotation puis les ruptures, avec rapport de qualité et capacité", () => {
    const d = draft({
      breaks: [
        { dayIndex: 1, afterRound: 2, kind: "rupture", label: "Duels", minutes: 15, sortOrder: 0, workshopId: "r-duels", ruptureFormat: "duels" },
        { dayIndex: 1, afterRound: 3, kind: "rupture", label: "Talent", minutes: 30, sortOrder: 1, workshopId: "r-pass", ruptureFormat: "passages" },
      ],
    });
    const result = generateSchedule({ draft: d, teams, workshops });
    const rotation = result.matches.filter((m) => m.phase === "rotation");
    const ruptures = result.matches.filter((m) => m.phase === "rupture");
    expect(rotation).toHaveLength(9);
    expect(result.quality.hardViolations).toEqual([]);
    expect(result.quality.repeatedPairs).toBe(0);
    expect(result.capacity.restingPerRound).toBe(0);
    expect(result.truncated).toBe(false);
    // Duels : 3 paires ; passages : une rencontre, horaires à partir du début du bloc (13:30 + 3 × 12 + 15).
    expect(ruptures.filter((m) => m.breakIndex === 0)).toHaveLength(3);
    const passages = ruptures.find((m) => m.breakIndex === 1)!;
    expect(passages.teams).toHaveLength(6);
    expect(passages.teams.map((t) => t.plannedAt).sort()[0]).toBe("2026-06-20T14:21:00+02:00");
    expect(result.ruptureOverruns).toEqual([]);
  });

  it("même graine, même planning", () => {
    const a = generateSchedule({ draft: draft(), teams, workshops });
    const b = generateSchedule({ draft: draft(), teams, workshops });
    expect(a.matches).toEqual(b.matches);
  });

  it("sans tour de rotation : aucune rencontre de rotation, pas d'erreur", () => {
    const d = draft({ days: [{ ...draft().days[0], roundCount: 0 }] });
    const result = generateSchedule({ draft: d, teams, workshops });
    expect(result.matches).toEqual([]);
  });

  it("refuse de générer sans atelier en rotation", () => {
    expect(() => generateSchedule({ draft: draft(), teams, workshops: [rupture("r", "duels")] })).toThrow(
      "NO_ROTATION_WORKSHOP",
    );
  });
});

describe("rebuildRuptures", () => {
  const teams = [1, 2, 3, 4].map((n) => team(n)).concat([5, 6].map((n) => team(n, "confirmed", "c2")));

  it("garde la rotation et recalcule les ruptures (format, horaires) ; seules les catégories du jour jouent", () => {
    const base = draft({
      days: [{ ...draft().days[0], roundCount: 1, categoryIds: ["c1"] }],
      breaks: [
        { dayIndex: 1, afterRound: 1, kind: "rupture", label: "R", minutes: 20, sortOrder: 0, workshopId: "r", ruptureFormat: "passages" },
      ],
      matches: [
        {
          phase: "rotation",
          round: 1,
          workshopId: "w1",
          categoryId: "c1",
          teams: [
            { teamId: "t1", position: 1 },
            { teamId: "t2", position: 2 },
          ],
        },
        { phase: "rupture", breakIndex: 0, workshopId: "r", categoryId: "c1", teams: [{ teamId: "t1", position: 1 }] },
      ],
    });
    const { draft: rebuilt, overruns } = rebuildRuptures(base, teams);
    expect(rebuilt.matches[0]).toEqual(base.matches[0]);
    const ruptureMatches = rebuilt.matches.filter((m) => m.phase === "rupture");
    expect(ruptureMatches).toHaveLength(1);
    expect(ruptureMatches[0].categoryId).toBe("c1");
    // 4 équipes, 20 min : un passage toutes les 5 min à partir de 13:42.
    expect(ruptureMatches[0].teams.map((t) => t.plannedAt).sort()).toEqual([
      "2026-06-20T13:42:00+02:00",
      "2026-06-20T13:47:00+02:00",
      "2026-06-20T13:52:00+02:00",
      "2026-06-20T13:57:00+02:00",
    ]);
    expect(overruns).toEqual([]);

    const free = rebuildRuptures({ ...base, breaks: [{ ...base.breaks[0], ruptureFormat: "free" }] }, teams);
    expect(free.draft.matches.filter((m) => m.phase === "rupture")).toEqual([]);
  });

  it("l'ordre de passage et les duels d'un bloc ne dépendent pas de sa place dans la liste des blocs", () => {
    const many = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => team(n));
    const passages = { dayIndex: 1, afterRound: 1, kind: "rupture" as const, label: "P", minutes: 40, workshopId: "rp", ruptureFormat: "passages" as const };
    const duels = { dayIndex: 1, afterRound: 1, kind: "rupture" as const, label: "D", minutes: 20, workshopId: "rd", ruptureFormat: "duels" as const };
    const orderOf = (d: ScheduleDraft, workshopId: string) =>
      d.matches
        .filter((m) => m.phase === "rupture" && m.workshopId === workshopId)
        .flatMap((m) => [...m.teams].sort((a, b) => (a.plannedAt ?? "").localeCompare(b.plannedAt ?? "")).map((t) => t.teamId));
    for (const seed of [1, 2, 3, 4, 5]) {
      const settings = { scenario: "single_day" as const, oddTeamMode: "bye" as const, seed };
      const first = rebuildRuptures(draft({ settings, breaks: [{ ...passages, sortOrder: 0 }, { ...duels, sortOrder: 1 }] }), many).draft;
      const second = rebuildRuptures(draft({ settings, breaks: [{ ...duels, sortOrder: 0 }, { ...passages, sortOrder: 1 }] }), many).draft;
      expect(orderOf(second, "rp")).toEqual(orderOf(first, "rp"));
      expect(orderOf(second, "rd")).toEqual(orderOf(first, "rd"));
    }
  });

  it("signale un bloc de passages trop court", () => {
    const base = draft({
      days: [{ ...draft().days[0], roundCount: 0 }],
      breaks: [
        { dayIndex: 1, afterRound: 0, kind: "rupture", label: "R", minutes: 3, sortOrder: 0, workshopId: "r", ruptureFormat: "passages" },
      ],
    });
    expect(rebuildRuptures(base, teams).overruns).toEqual([{ breakIndex: 0, minutes: 3 }]);
    expect(ruptureOverruns(base, teams)).toEqual([{ breakIndex: 0, minutes: 3 }]);
  });
});

describe("setDayRoundCount", () => {
  const twoDays = draft({
    days: [
      { dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 6, categoryIds: null },
      { dayIndex: 2, date: "2026-06-21", startTime: "09:30", targetEndTime: null, roundCount: 6, categoryIds: null },
    ],
    breaks: [
      { dayIndex: 1, afterRound: 5, kind: "pause", label: "Pause", minutes: 10, sortOrder: 0 },
      { dayIndex: 2, afterRound: 6, kind: "show", label: "Show", minutes: 10, sortOrder: 1 },
      { dayIndex: 2, afterRound: 9, kind: "snack", label: "Goûter", minutes: 20, sortOrder: 2 },
    ],
    matches: [{ phase: "rotation", round: 1, workshopId: "w1", categoryId: "c1", teams: [] }],
  });

  it("change les tours d'un jour, recale les blocs et vide la rotation (à régénérer)", () => {
    const next = setDayRoundCount(twoDays, 1, 4);
    expect(next.days.map((d) => d.roundCount)).toEqual([4, 6]);
    expect(next.breaks.map((b) => [b.dayIndex, b.afterRound])).toEqual([
      [1, 4],
      [2, 4],
      [2, 7],
    ]);
    expect(next.matches).toEqual([]);
    expect(twoDays.days[0].roundCount).toBe(6);
  });
});

describe("normalizeBreaks", () => {
  it("trie les blocs (jour, tour, ordre), renumérote l'ordre et ramène chaque bloc dans sa journée", () => {
    const days = [
      { dayIndex: 1, date: "2026-06-20", startTime: "13:30", targetEndTime: null, roundCount: 4, categoryIds: null },
      { dayIndex: 2, date: "2026-06-21", startTime: "09:30", targetEndTime: null, roundCount: 4, categoryIds: null },
    ];
    const input = [
      { dayIndex: 2, afterRound: 2, kind: "pause" as const, label: "Trop tôt", minutes: 5, sortOrder: 0 },
      { dayIndex: 1, afterRound: 3, kind: "show" as const, label: "B", minutes: 5, sortOrder: 9 },
      { dayIndex: 1, afterRound: 3, kind: "show" as const, label: "A", minutes: 5, sortOrder: 4 },
    ];
    const breaks = normalizeBreaks(days, input);
    // Indice d'origine de chaque bloc trié (clés stables de l'éditeur de blocs).
    expect(normalizeBreaksWithOrder(days, input)).toEqual({ breaks, order: [2, 1, 0] });
    expect(breaks.map((b) => [b.label, b.dayIndex, b.afterRound, b.sortOrder])).toEqual([
      ["A", 1, 3, 0],
      ["B", 1, 3, 1],
      ["Trop tôt", 2, 4, 2],
    ]);
  });
});

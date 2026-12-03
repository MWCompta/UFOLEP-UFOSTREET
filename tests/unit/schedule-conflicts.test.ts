import { describe, expect, it } from "vitest";
import luneville from "../../docs/references/rotation-luneville-2026-16-equipes-8-ateliers-12-tours.json";
import { detectConflicts } from "@/domain/schedule/conflicts";
import type {
  PlannedMatch,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const team = (n: number, categoryId = "c1", status = "confirmed"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  status,
});

const workshop = (i: number, ruleType = "ranking"): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: `Terrain ${i}`,
  ruleType,
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
});

const rm = (
  round: number,
  w: number,
  nums: number[],
  categoryId = "c1",
): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId: `w${w}`,
  categoryId,
  teams: nums.map((n, i) => ({ teamId: `t${n}`, position: i + 1 })),
});

const draftOf = (
  matches: PlannedMatch[],
  roundCount: number,
  extra: Partial<ScheduleDraft> = {},
): ScheduleDraft => ({
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 12,
  days: [
    {
      dayIndex: 1,
      date: "2026-12-05",
      startTime: "09:30",
      targetEndTime: null,
      roundCount,
      categoryIds: null,
    },
  ],
  breaks: [],
  matches,
  ...extra,
});

const codes = (c: { code: string }[]) => c.map((x) => x.code);

describe("detectConflicts — Lunéville 2026", () => {
  it("planning de référence : aucun bloquant, aucun avertissement", () => {
    const tours = luneville.tours as number[][][];
    const matches = tours.flatMap((pairs, r) =>
      pairs.map((pair, w) => rm(r + 1, w + 1, pair)),
    );
    const draft = draftOf(matches, tours.length);
    const ctx = {
      teams: Array.from({ length: luneville.equipes }, (_, i) => team(i + 1)),
      workshops: luneville.ateliers.map((_, i) => workshop(i + 1)),
    };
    expect(detectConflicts(draft, ctx)).toEqual([]);
  });
});

describe("detectConflicts — codes", () => {
  const teams = [1, 2, 3, 4, 5, 6].map((n) => team(n));
  const workshops = [workshop(1), workshop(2), workshop(3, "versus")];
  const ctx = { teams, workshops };
  const find = (d: ScheduleDraft, code: string, c = ctx) =>
    detectConflicts(d, c).filter((x) => x.code === code);

  it("TEAM_TWICE_IN_ROUND (bloquant)", () => {
    const [c] = find(
      draftOf([rm(1, 1, [1, 2]), rm(1, 2, [1, 3])], 1),
      "TEAM_TWICE_IN_ROUND",
    );
    expect(c).toMatchObject({ level: "blocking", round: 1, teamIds: ["t1"] });
    expect(c.message).toMatch(/Tour 1/);
  });

  it("TEAM_TWICE_IN_ROUND dans un même bloc de rupture", () => {
    const rup = (w: number, nums: number[]): PlannedMatch => ({
      phase: "rupture",
      breakIndex: 0,
      workshopId: `w${w}`,
      categoryId: "c1",
      teams: nums.map((n, i) => ({ teamId: `t${n}`, position: i + 1 })),
    });
    const draft = draftOf([rup(1, [1, 2]), rup(2, [1, 3])], 1, {
      breaks: [
        {
          dayIndex: 1,
          afterRound: 1,
          kind: "rupture",
          label: "Agilité",
          minutes: 10,
          workshopId: "w1",
          ruptureFormat: "passages",
          sortOrder: 0,
        },
      ],
    });
    const found = find(draft, "TEAM_TWICE_IN_ROUND");
    expect(found).toHaveLength(1);
    expect(found[0].level).toBe("blocking");
    expect(found[0].round).toBeUndefined();
  });

  it("WORKSHOP_TWICE_IN_ROUND (bloquant)", () => {
    const [c] = find(
      draftOf([rm(1, 1, [1, 2]), rm(1, 1, [3, 4])], 1),
      "WORKSHOP_TWICE_IN_ROUND",
    );
    expect(c).toMatchObject({ level: "blocking", round: 1, workshopId: "w1" });
  });

  it("CATEGORY_MIX entre équipes d'une rencontre (rotation et rupture)", () => {
    const mixed = [...teams, team(7, "c2")];
    const c2 = { teams: mixed, workshops };
    const [c] = find(draftOf([rm(1, 1, [1, 7])], 1), "CATEGORY_MIX", c2);
    expect(c).toMatchObject({ level: "blocking", round: 1 });
    const rup: PlannedMatch = {
      phase: "rupture",
      breakIndex: 0,
      workshopId: "w1",
      categoryId: "c1",
      teams: [
        { teamId: "t1", position: 1 },
        { teamId: "t7", position: 2 },
      ],
    };
    const d = draftOf([rup], 1, {
      breaks: [
        {
          dayIndex: 1,
          afterRound: 1,
          kind: "rupture",
          label: "R",
          minutes: 10,
          workshopId: "w1",
          ruptureFormat: "duels",
          sortOrder: 0,
        },
      ],
    });
    expect(find(d, "CATEGORY_MIX", c2)).toHaveLength(1);
  });

  it("CATEGORY_MIX quand la catégorie ne joue pas ce jour-là", () => {
    const d = draftOf([rm(1, 1, [1, 2])], 1);
    d.days[0].categoryIds = ["c2"];
    expect(find(d, "CATEGORY_MIX")).toHaveLength(1);
  });

  it("TRIO_NOT_ALLOWED sur un atelier versus", () => {
    const [c] = find(draftOf([rm(1, 3, [1, 2, 3])], 1), "TRIO_NOT_ALLOWED");
    expect(c).toMatchObject({ level: "blocking", workshopId: "w3" });
    expect(find(draftOf([rm(1, 1, [1, 2, 3])], 1), "TRIO_NOT_ALLOWED")).toEqual(
      [],
    );
  });

  it("TEAM_NOT_ELIGIBLE : rejetée, en attente, liste d'attente ou inconnue", () => {
    for (const status of ["rejected", "pending", "waitlisted"]) {
      const c = {
        teams: [team(1), team(2, "c1", status)],
        workshops,
      };
      const found = find(
        draftOf([rm(1, 1, [1, 2])], 1),
        "TEAM_NOT_ELIGIBLE",
        c,
      );
      expect(found).toHaveLength(1);
      expect(found[0]).toMatchObject({ level: "blocking", teamIds: ["t2"] });
    }
    expect(
      find(draftOf([rm(1, 1, [1, 99])], 1), "TEAM_NOT_ELIGIBLE"),
    ).toHaveLength(1);
  });

  it("une équipe forfait au planning n'est pas un conflit", () => {
    const c = { teams: [team(1), team(2, "c1", "forfeit")], workshops };
    expect(
      find(draftOf([rm(1, 1, [1, 2])], 1), "TEAM_NOT_ELIGIBLE", c),
    ).toEqual([]);
  });

  it("TEAM_CATEGORY_CHANGED : la catégorie de l'équipe a changé", () => {
    const c = {
      teams: [team(1), team(2), team(3, "c2"), team(4, "c2")],
      workshops,
    };
    const found = find(
      draftOf([rm(1, 1, [3, 4], "c1")], 1),
      "TEAM_CATEGORY_CHANGED",
      c,
    );
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ level: "blocking", round: 1 });
    expect(found[0].message).toMatch(/régénérez|déplacez/i);
    expect(
      find(draftOf([rm(1, 1, [3, 4], "c1")], 1), "CATEGORY_MIX", c),
    ).toEqual([]);
  });

  it("REPEATED_OPPONENT (avertissement)", () => {
    const [c] = find(
      draftOf([rm(1, 1, [1, 2]), rm(2, 1, [1, 2])], 2),
      "REPEATED_OPPONENT",
    );
    expect(c).toMatchObject({ level: "warning", teamIds: ["t1", "t2"] });
  });

  it("UNVISITED_WORKSHOP (avertissement)", () => {
    const c = {
      teams: [team(1), team(2)],
      workshops: [workshop(1), workshop(2)],
    };
    const found = find(
      draftOf([rm(1, 1, [1, 2]), rm(2, 1, [1, 2])], 2),
      "UNVISITED_WORKSHOP",
      c,
    );
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ level: "warning", workshopId: "w2" });
  });

  it("REST_IMBALANCE (avertissement)", () => {
    // Équipe 3 au repos 3 tours, les autres jamais.
    const c = { teams: [team(1), team(2), team(3)], workshops: [workshop(1)] };
    const d = draftOf(
      [rm(1, 1, [1, 2]), rm(2, 1, [1, 2]), rm(3, 1, [1, 2])],
      3,
    );
    const found = find(d, "REST_IMBALANCE", c);
    expect(found).toHaveLength(1);
    expect(found[0].level).toBe("warning");
  });

  it("TEAM_MISSING : confirmée ou présente absente du planning (avertissement)", () => {
    const c = {
      teams: [team(1), team(2), team(3, "c1", "present")],
      workshops: [workshop(1)],
    };
    const found = find(draftOf([rm(1, 1, [1, 2])], 1), "TEAM_MISSING", c);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: "warning", teamIds: ["t3"] });
  });

  it("messages en français", () => {
    const all = detectConflicts(
      draftOf([rm(1, 1, [1, 2]), rm(1, 2, [1, 3])], 1),
      ctx,
    );
    expect(codes(all)).toContain("TEAM_TWICE_IN_ROUND");
    for (const c of all) expect(c.message).toMatch(/[a-zé]/);
  });
});

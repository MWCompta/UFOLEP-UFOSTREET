import { describe, expect, it } from "vitest";
import luneville from "../../docs/references/rotation-luneville-2026-16-equipes-8-ateliers-12-tours.json";
import { detectConflicts, roundsOf } from "@/domain/schedule/conflicts";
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
  groupId: categoryId,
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
  groupId: categoryId,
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
      groupId: "c1",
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
      groupId: "c1",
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

  it("REPEATED_OPPONENT : une seule entrée, tous les tours des rencontres marqués", () => {
    const found = find(
      draftOf([rm(1, 1, [1, 2]), rm(2, 2, [3, 4]), rm(3, 1, [1, 2])], 3),
      "REPEATED_OPPONENT",
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ round: 3, rounds: [1, 3] });
  });

  it("TEAM_NOT_ELIGIBLE : statut affiché en français", () => {
    const c = { teams: [team(1), team(2, "c1", "waitlisted")], workshops };
    const [found] = find(draftOf([rm(1, 1, [1, 2])], 1), "TEAM_NOT_ELIGIBLE", c);
    expect(found.message).toBe("Équipe 2 (n° 2) ne peut pas être planifiée (statut « Liste d'attente »).");
  });

  it("CATEGORY_UNKNOWN : catégorie inconnue sur une rencontre ou une journée (bloquant)", () => {
    const c = { teams: [team(1), team(2)], workshops, categories: [{ id: "c1", label: "11-14 ans" }] };
    const onMatch = find(draftOf([rm(1, 1, [1, 2], "c9")], 1), "CATEGORY_UNKNOWN", c);
    expect(onMatch).toHaveLength(1);
    expect(onMatch[0]).toMatchObject({ level: "blocking", round: 1, workshopId: "w1" });
    const d = draftOf([rm(1, 1, [1, 2])], 1);
    d.days[0].categoryIds = ["c1", "c9"];
    const onDay = find(d, "CATEGORY_UNKNOWN", c);
    expect(onDay).toHaveLength(1);
    expect(onDay[0].level).toBe("blocking");
    expect(onDay[0].message).toMatch(/^Jour 1 : /);
    // Sans liste de catégories dans le contexte : pas de contrôle.
    expect(find(draftOf([rm(1, 1, [1, 2], "c9")], 1), "CATEGORY_UNKNOWN")).toEqual([]);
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

describe("detectConflicts — règles de structure (miroir de save_schedule)", () => {
  const teams = [1, 2, 3, 4, 5, 6].map((n) => team(n));
  const off = { ...workshop(9), inRotation: false };
  const ctx = { teams, workshops: [workshop(1), workshop(2), off] };
  const blockingOf = (
    d: ScheduleDraft,
    c: Parameters<typeof detectConflicts>[1] = ctx,
  ) => detectConflicts(d, c).filter((x) => x.level === "blocking");
  const brk = (over: Partial<ScheduleDraft["breaks"][number]> = {}) => ({
    dayIndex: 1,
    afterRound: 1,
    kind: "rupture" as const,
    label: "Agilité",
    minutes: 10,
    workshopId: "w1",
    ruptureFormat: "together" as const,
    sortOrder: 0,
    ...over,
  });
  const rup = (over: Partial<PlannedMatch> = {}): PlannedMatch => ({
    phase: "rupture",
    breakIndex: 0,
    workshopId: "w1",
    groupId: "c1",
    teams: [1, 2].map((n, i) => ({ teamId: `t${n}`, position: i + 1 })),
    ...over,
  });
  const ruptureCtx = {
    teams,
    workshops: [
      { ...workshop(1), isRupture: true, inRotation: false },
      workshop(2),
    ],
  };

  it("WORKSHOP_INVALID : atelier inconnu ou hors rotation", () => {
    expect(blockingOf(draftOf([rm(1, 7, [1, 2])], 1))).toEqual([
      expect.objectContaining({
        code: "WORKSHOP_INVALID",
        round: 1,
        workshopId: "w7",
        message: "Tour 1 : l'atelier w7 est inconnu.",
      }),
    ]);
    expect(
      blockingOf(draftOf([rm(1, 9, [1, 2])], 1)).map((c) => c.code),
    ).toEqual(["WORKSHOP_INVALID"]);
  });

  it("ROUND_OUT_OF_RANGE : tour hors de 1..Σ tours", () => {
    for (const round of [0, 3])
      expect(
        blockingOf(draftOf([rm(round, 1, [1, 2])], 2)).map((c) => c.code),
      ).toEqual(["ROUND_OUT_OF_RANGE"]);
  });

  it("MATCH_SIZE_INVALID : rotation à 1 ou 4 équipes, toute rencontre à 0 ou 65", () => {
    expect(blockingOf(draftOf([rm(1, 1, [1])], 1)).map((c) => c.code)).toEqual([
      "MATCH_SIZE_INVALID",
    ]);
    expect(
      blockingOf(draftOf([rm(1, 1, [1, 2, 3, 4])], 1)).map((c) => c.code),
    ).toEqual(["MATCH_SIZE_INVALID"]);
    const d = (n: number) =>
      draftOf(
        [
          rup({
            teams: Array.from({ length: n }, (_, i) => ({
              teamId: `t${i % 6}`,
              position: i + 1,
            })),
          }),
        ],
        1,
        {
          breaks: [brk()],
        },
      );
    expect(blockingOf(d(0), ruptureCtx).map((c) => c.code)).toEqual([
      "MATCH_SIZE_INVALID",
    ]);
    expect(blockingOf(d(65), ruptureCtx).map((c) => c.code)).toContain(
      "MATCH_SIZE_INVALID",
    );
    // Une rencontre de rupture à une équipe est valide.
    expect(
      blockingOf(
        draftOf([rup({ teams: [{ teamId: "t1", position: 1 }] })], 1, {
          breaks: [brk()],
        }),
        ruptureCtx,
      ),
    ).toEqual([]);
  });

  it("BREAK_INVALID / WORKSHOP_INVALID : rencontre de rupture mal rattachée", () => {
    const run = (m: PlannedMatch, breaks = [brk()]) =>
      blockingOf(draftOf([m], 1, { breaks }), ruptureCtx).map((c) => c.code);
    expect(run(rup())).toEqual([]);
    expect(run(rup({ breakIndex: undefined }))).toEqual(["BREAK_INVALID"]);
    expect(run(rup({ breakIndex: 3 }))).toEqual(["BREAK_INVALID"]);
    expect(run(rup(), [brk({ kind: "pause" })])).toEqual(["BREAK_INVALID"]);
    expect(run(rup({ workshopId: "w2" }))).toEqual(["WORKSHOP_INVALID"]);
    expect(run(rup(), [brk({ workshopId: "w2" })])).toEqual([
      "WORKSHOP_INVALID",
    ]);
  });

  it("ROUND_OUT_OF_RANGE / BREAK_INVALID : bloc hors plage ou hors de sa journée", () => {
    const two = (b: ScheduleDraft["breaks"][number]) => {
      const d = draftOf([], 2, { breaks: [b] });
      d.days.push({
        dayIndex: 2,
        date: "2026-12-06",
        startTime: "09:30",
        targetEndTime: null,
        roundCount: 2,
        categoryIds: null,
      });
      return d.matches.length === 0 ? blockingOf(d, ruptureCtx) : [];
    };
    expect(two(brk({ afterRound: 9 }))).toEqual([
      expect.objectContaining({
        code: "ROUND_OUT_OF_RANGE",
        level: "blocking",
      }),
    ]);
    // Jour 1 couvre les tours 0 à 2 : 3 appartient au jour 2.
    expect(two(brk({ afterRound: 3 })).map((c) => c.code)).toEqual([
      "ROUND_OUT_OF_RANGE",
    ]);
    expect(two(brk({ afterRound: 2 }))).toEqual([]);
    expect(two(brk({ dayIndex: 2, afterRound: 2 }))).toEqual([]);
    expect(two(brk({ dayIndex: 7 })).map((c) => c.code)).toEqual([
      "BREAK_INVALID",
    ]);
  });

  it("forfait : refusé s'il n'était pas déjà planifié (previouslyScheduledTeamIds)", () => {
    const c = {
      teams: [team(1), team(2, "c1", "forfeit")],
      workshops: ctx.workshops,
    };
    const d = draftOf([rm(1, 1, [1, 2])], 1);
    expect(blockingOf(d, c)).toEqual([]);
    expect(blockingOf(d, { ...c, previouslyScheduledTeamIds: ["t2"] })).toEqual(
      [],
    );
    expect(
      blockingOf(d, { ...c, previouslyScheduledTeamIds: [] }).map((x) => [
        x.code,
        x.teamIds,
      ]),
    ).toEqual([["TEAM_NOT_ELIGIBLE", ["t2"]]]);
  });

  it("TEAM_CATEGORY_CHANGED : message neutre, une seule fois par équipe", () => {
    const c = {
      teams: [team(1, "c2"), team(2, "c2")],
      workshops: ctx.workshops,
    };
    const list = blockingOf(draftOf([rm(1, 1, [1, 1, 2])], 1), c).filter(
      (x) => x.code === "TEAM_CATEGORY_CHANGED",
    );
    expect(list.map((x) => x.teamIds)).toEqual([["t1"], ["t2"]]);
    expect(list[0].message).toBe(
      "Tour 1 : la catégorie de Équipe 1 (n° 1) ne correspond pas à celle de la rencontre. Régénérez le planning ou déplacez l'équipe.",
    );
    expect(list[0].message).not.toMatch(/génération/);
  });

  it("CATEGORY_MIX et TEAM_CATEGORY_CHANGED sont exclusifs (dans les deux sens)", () => {
    const c = {
      teams: [team(1), team(2, "c2"), team(3, "c2")],
      workshops: ctx.workshops,
    };
    const mixed = blockingOf(draftOf([rm(1, 1, [1, 2])], 1), c).map(
      (x) => x.code,
    );
    expect(mixed).toEqual(["CATEGORY_MIX"]);
    const changed = blockingOf(draftOf([rm(1, 1, [2, 3])], 1), c).map(
      (x) => x.code,
    );
    expect(changed).toEqual(["TEAM_CATEGORY_CHANGED", "TEAM_CATEGORY_CHANGED"]);
  });

  it("CATEGORY_MIX : catégorie absente de la journée d'une rencontre de rupture", () => {
    const d = draftOf([rup()], 1, { breaks: [brk()] });
    d.days[0].categoryIds = ["c2"];
    expect(blockingOf(d, ruptureCtx).map((x) => x.code)).toEqual([
      "CATEGORY_MIX",
    ]);
  });

  it("TEAM_MISSING : catégorie à une seule équipe exclue", () => {
    const c = {
      teams: [team(1), team(2), team(3, "c2")],
      workshops: [workshop(1)],
    };
    const out = detectConflicts(draftOf([rm(1, 1, [1, 2])], 1), c);
    expect(out.filter((x) => x.code === "TEAM_MISSING")).toEqual([]);
  });

  it("REST_IMBALANCE : évalué par catégorie", () => {
    const c = {
      teams: [team(1), team(2), team(3), team(4, "c2"), team(5, "c2")],
      workshops: [workshop(1), workshop(2)],
    };
    const d = draftOf(
      [1, 2, 3].flatMap((r) => [rm(r, 1, [1, 2]), rm(r, 2, [4, 5], "c2")]),
      3,
    );
    const found = detectConflicts(d, c).filter(
      (x) => x.code === "REST_IMBALANCE",
    );
    expect(found).toHaveLength(1);
    expect(found[0].teamIds.sort()).toEqual(["t1", "t2", "t3"]);
  });

  it("messages exacts en français", () => {
    const d = draftOf([rm(1, 1, [1, 2]), rm(1, 2, [1, 3])], 1);
    expect(blockingOf(d).map((c) => c.message)).toEqual([
      "Tour 1 : Équipe 1 (n° 1) joue plusieurs rencontres.",
    ]);
  });
});

describe("roundsOf", () => {
  it("resetVisits au début des journées suivantes seulement en full_each_day", () => {
    const mk = (scenario: ScheduleDraft["settings"]["scenario"]) => {
      const d = draftOf([], 2);
      d.settings.scenario = scenario;
      d.days.push({
        dayIndex: 2,
        date: "2026-12-06",
        startTime: "09:30",
        targetEndTime: null,
        roundCount: 2,
        categoryIds: null,
      });
      return roundsOf(d).map((r) => !!r.resetVisits);
    };
    expect(mk("full_each_day")).toEqual([false, false, true, false]);
    expect(mk("split_two_days")).toEqual([false, false, false, false]);
  });
});

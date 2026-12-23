import { describe, expect, it } from "vitest";
import type { Conflict } from "@/domain/schedule/conflicts";
import type {
  PlannedMatch,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";
import {
  clickGrid,
  conflictMarks,
  gridRows,
  playTeam,
  restingTeams,
  restTeam,
  type GridContext,
} from "@/lib/schedule/grid";

const team = (n: number, categoryId = "c1"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status: "confirmed",
});
const workshop = (i: number, over: Partial<WorkshopRef> = {}): WorkshopRef => ({
  id: `w${i}`,
  label: `Atelier ${i}`,
  locationLabel: `Terrain ${i}`,
  ruleType: "ranking",
  durationMinutes: 10,
  inRotation: true,
  isRupture: false,
  ruptureFormat: "together",
  ...over,
});
const rm = (round: number, w: number, nums: number[], categoryId = "c1"): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId: `w${w}`,
  groupId: categoryId,
  teams: nums.map((n, i) => ({ teamId: `t${n}`, position: i + 1 })),
});
const draftOf = (matches: PlannedMatch[], over: Partial<ScheduleDraft> = {}): ScheduleDraft => ({
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 12,
  days: [{ dayIndex: 1, date: "2026-12-05", startTime: "09:30", targetEndTime: null, roundCount: 2, categoryIds: null }],
  breaks: [],
  matches,
  ...over,
});

// 6 équipes c1 + 2 équipes c2, 4 ateliers ; t5, t6 (c1) et t7, t8 (c2) au repos au tour 1.
const ctx: GridContext = {
  teams: [1, 2, 3, 4, 5, 6].map((n) => team(n)).concat([team(7, "c2"), team(8, "c2")]),
  workshops: [1, 2, 3, 4].map((i) => workshop(i)).concat([workshop(9, { inRotation: false, isRupture: true })]),
};
const base = () => draftOf([rm(1, 1, [1, 2]), rm(1, 2, [3, 4]), rm(2, 1, [1, 3]), rm(2, 2, [2, 4]), rm(2, 3, [5, 6])]);
const at = (d: ScheduleDraft, round: number, w: number) =>
  d.matches.find((m) => m.phase === "rotation" && m.round === round && m.workshopId === `w${w}`);
const ids = (m: PlannedMatch | undefined) => m?.teams.map((t) => t.teamId);
const teamTarget = (round: number, n: number) => ({ kind: "team" as const, round, teamId: `t${n}` });
const cellTarget = (round: number, w: number) => ({ kind: "cell" as const, round, workshopId: `w${w}` });

describe("clickGrid : sélection", () => {
  it("un clic sur une équipe la sélectionne sans modifier le planning", () => {
    const draft = base();
    const step = clickGrid(draft, null, teamTarget(1, 1), ctx);
    expect(step.selection).toEqual(teamTarget(1, 1));
    expect(step.draft).toBe(draft);
    expect(step.message).toMatch(/Équipe 1 \(n° 1\) sélectionnée/);
  });

  it("un second clic sur la même équipe annule la sélection", () => {
    const draft = base();
    const step = clickGrid(draft, teamTarget(1, 1), teamTarget(1, 1), ctx);
    expect(step.selection).toBeNull();
    expect(step.draft).toBe(draft);
  });

  it("une case occupée sélectionne la rencontre ; une case libre sans sélection ne fait rien", () => {
    const draft = base();
    expect(clickGrid(draft, null, cellTarget(1, 1), ctx).selection).toEqual({ kind: "match", round: 1, workshopId: "w1" });
    const empty = clickGrid(draft, null, cellTarget(1, 3), ctx);
    expect(empty.selection).toBeNull();
    expect(empty.draft).toBe(draft);
    expect(empty.message).toMatch(/Case libre/);
  });

  it("une équipe d'un autre tour remplace la sélection sans rien échanger", () => {
    const draft = base();
    const step = clickGrid(draft, teamTarget(1, 1), teamTarget(2, 2), ctx);
    expect(step.selection).toEqual(teamTarget(2, 2));
    expect(step.draft).toBe(draft);
  });
});

describe("clickGrid : éditions", () => {
  it("deux équipes du même tour → échange, sélection vidée", () => {
    const step = clickGrid(base(), teamTarget(1, 1), teamTarget(1, 3), ctx);
    expect(ids(at(step.draft, 1, 1))).toEqual(["t3", "t2"]);
    expect(ids(at(step.draft, 1, 2))).toEqual(["t1", "t4"]);
    expect(step.selection).toBeNull();
    expect(step.message).toMatch(/échangées/);
  });

  it("une équipe qui joue échangée avec une équipe au repos", () => {
    const step = clickGrid(base(), teamTarget(1, 2), teamTarget(1, 5), ctx);
    expect(ids(at(step.draft, 1, 1))).toEqual(["t1", "t5"]);
    expect(restingTeams(step.draft, 1, ctx).map((t) => t.id)).toContain("t2");
  });

  it("deux équipes au repos de la même catégorie → elles jouent ensemble sur le premier atelier libre", () => {
    const step = clickGrid(base(), teamTarget(1, 5), teamTarget(1, 6), ctx);
    expect(ids(at(step.draft, 1, 3))).toEqual(["t5", "t6"]);
    expect(at(step.draft, 1, 3)?.groupId).toBe("c1");
  });

  it("deux équipes au repos de catégories différentes : refus expliqué, planning inchangé", () => {
    const draft = base();
    const step = clickGrid(draft, teamTarget(1, 5), teamTarget(1, 7), ctx);
    expect(step.draft).toBe(draft);
    expect(step.message).toMatch(/catégories différentes/);
    expect(step.selection).toBeNull();
  });

  it("deux équipes au repos de catégories différentes d'un même groupe → elles jouent ensemble", () => {
    const merged: GridContext = {
      ...ctx,
      teams: ctx.teams.map((t) => ({ ...t, groupId: "g12" })),
    };
    const step = clickGrid(base(), teamTarget(1, 5), teamTarget(1, 7), merged);
    expect(ids(at(step.draft, 1, 3))).toEqual(["t5", "t7"]);
    expect(at(step.draft, 1, 3)?.groupId).toBe("g12");
  });

  it("une rencontre puis une case libre du même tour → déplacement", () => {
    const step = clickGrid(base(), { kind: "match", round: 1, workshopId: "w1" }, cellTarget(1, 4), ctx);
    expect(at(step.draft, 1, 1)).toBeUndefined();
    expect(ids(at(step.draft, 1, 4))).toEqual(["t1", "t2"]);
    expect(step.selection).toBeNull();
    expect(step.message).toMatch(/déplacée/);
  });

  it("une rencontre puis une case occupée du même tour → échange des ateliers", () => {
    const step = clickGrid(base(), { kind: "match", round: 1, workshopId: "w1" }, cellTarget(1, 2), ctx);
    expect(ids(at(step.draft, 1, 2))).toEqual(["t1", "t2"]);
    expect(ids(at(step.draft, 1, 1))).toEqual(["t3", "t4"]);
    expect(step.message).toMatch(/échangée/);
  });

  it("une rencontre puis une case d'un autre tour : pas de déplacement entre tours", () => {
    const draft = base();
    const step = clickGrid(draft, { kind: "match", round: 1, workshopId: "w1" }, cellTarget(2, 4), ctx);
    expect(step.draft).toBe(draft);
    expect(step.selection).toBeNull();
  });

  it("une équipe au repos puis une case libre → elle joue avec une autre équipe au repos de sa catégorie", () => {
    const step = clickGrid(base(), teamTarget(1, 7), cellTarget(1, 4), ctx);
    expect(ids(at(step.draft, 1, 4))).toEqual(["t7", "t8"]);
    expect(at(step.draft, 1, 4)?.groupId).toBe("c2");
  });

  it("équipe au repos seule de sa catégorie (ou de son groupe fusionné) : message selon le groupe", () => {
    // Tour 1 : t5, t6 (c1) jouent ; t7 seule de c2 au repos.
    const draft = draftOf([rm(1, 1, [1, 2]), rm(1, 2, [3, 4]), rm(1, 3, [5, 6]), rm(2, 1, [1, 3])]);
    const solo = { ...ctx, teams: ctx.teams.filter((t) => t.id !== "t8") };
    expect(clickGrid(draft, teamTarget(1, 7), cellTarget(1, 4), solo).message).toBe(
      "Tour 1 : aucune autre équipe de la catégorie de Équipe 7 (n° 7) n'est au repos.",
    );
    const merged = { ...solo, teams: solo.teams.map((t) => ({ ...t, groupId: "g12" })) };
    expect(clickGrid(draft, teamTarget(1, 7), cellTarget(1, 4), merged).message).toBe(
      "Tour 1 : aucune autre équipe du groupe de Équipe 7 (n° 7) n'est au repos.",
    );
  });

  it("une équipe qui joue puis une case libre : refus expliqué, sélection gardée", () => {
    const draft = base();
    const step = clickGrid(draft, teamTarget(1, 1), cellTarget(1, 4), ctx);
    expect(step.draft).toBe(draft);
    expect(step.selection).toEqual(teamTarget(1, 1));
    expect(step.message).toMatch(/sa rencontre/);
  });
});

describe("restTeam / playTeam", () => {
  it("« Mettre au repos » : la rencontre à deux disparaît, les deux équipes passent au repos", () => {
    const step = restTeam(base(), 1, "t1", ctx);
    expect(at(step.draft, 1, 1)).toBeUndefined();
    expect(restingTeams(step.draft, 1, ctx).map((t) => t.id)).toEqual(expect.arrayContaining(["t1", "t2"]));
    expect(step.selection).toBeNull();
  });

  it("« Mettre au repos » sur une équipe déjà au repos : message, planning inchangé", () => {
    const draft = base();
    const step = restTeam(draft, 1, "t5", ctx);
    expect(step.draft).toBe(draft);
    expect(step.message).toMatch(/déjà au repos/);
  });

  it("« Faire jouer » : premier atelier en rotation libre, partenaire au repos de la même catégorie", () => {
    const step = playTeam(base(), 1, "t6", ctx);
    expect(ids(at(step.draft, 1, 3))).toEqual(["t6", "t5"]);
  });

  it("« Faire jouer » sans atelier libre : message, planning inchangé", () => {
    const draft = draftOf([rm(1, 1, [1, 2]), rm(1, 2, [3, 4]), rm(1, 3, [7, 8]), rm(1, 4, [9, 10])]);
    const step = playTeam(draft, 1, "t5", ctx);
    expect(step.draft).toBe(draft);
    expect(step.message).toMatch(/aucun atelier libre/);
  });
});

describe("restingTeams", () => {
  it("équipes planifiables qui ne jouent pas au tour, catégories du jour seulement", () => {
    const draft = base();
    expect(restingTeams(draft, 1, ctx).map((t) => t.id)).toEqual(["t5", "t6", "t7", "t8"]);
    const c1Only = { ...draft, days: [{ ...draft.days[0], categoryIds: ["c1"] }] };
    expect(restingTeams(c1Only, 1, ctx).map((t) => t.id)).toEqual(["t5", "t6"]);
  });
});

describe("gridRows", () => {
  it("intertitres de jour, tours et pauses dans l'ordre du déroulé, avec horaires", () => {
    const draft = base();
    draft.breaks = [{ dayIndex: 1, afterRound: 1, kind: "pause", label: "Pause", minutes: 10, sortOrder: 0 }];
    const rows = gridRows(draft);
    expect(rows.map((r) => r.kind)).toEqual(["day", "round", "break", "round"]);
    expect(rows[1]).toMatchObject({ kind: "round", round: 1, start: "2026-12-05T09:30:00+01:00" });
    expect(rows[2]).toMatchObject({ kind: "break", breakIndex: 0, label: "Pause" });
  });
});

describe("conflictMarks", () => {
  it("un conflit sur plusieurs tours (adversaire répété) marque l'équipe à chacun", () => {
    const marks = conflictMarks([
      { level: "warning", code: "REPEATED_OPPONENT", round: 3, rounds: [1, 3], teamIds: ["t1", "t2"], message: "" },
    ]);
    for (const round of [1, 3]) for (const id of ["t1", "t2"]) expect(marks.team(round, id)).toBe("warning");
    expect(marks.team(2, "t1")).toBeUndefined();
  });

  it("niveau le plus grave par case (tour × atelier) et par équipe d'un tour ; rien sans tour", () => {
    const c = (over: Partial<Conflict>): Conflict => ({
      level: "warning",
      code: "REPEATED_OPPONENT",
      teamIds: [],
      message: "",
      ...over,
    });
    const marks = conflictMarks([
      c({ round: 2, teamIds: ["t1", "t3"] }),
      c({ level: "blocking", code: "CATEGORY_MIX", round: 2, workshopId: "w1", teamIds: ["t1"] }),
      c({ code: "UNVISITED_WORKSHOP", workshopId: "w2", teamIds: ["t4"] }),
    ]);
    expect(marks.cell("2|w1")).toBe("blocking");
    expect(marks.team(2, "t1")).toBe("blocking");
    expect(marks.team(2, "t3")).toBe("warning");
    expect(marks.team(1, "t4")).toBeUndefined();
    expect(marks.cell("1|w2")).toBeUndefined();
  });
});

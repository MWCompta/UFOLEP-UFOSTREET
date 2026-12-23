import { describe, expect, it } from "vitest";
import { detectConflicts } from "@/domain/schedule/conflicts";
import {
  applyEdit,
  moveMatch,
  pairWithRest,
  redo,
  setRest,
  swapTeams,
  undo,
  type History,
} from "@/domain/schedule/edits";
import type {
  PlannedMatch,
  ScheduleDraft,
  TeamRef,
  WorkshopRef,
} from "@/domain/schedule/types";

const team = (n: number, categoryId = "c1"): TeamRef => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId,
  groupId: categoryId,
  status: "confirmed",
});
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
const draftOf = (matches: PlannedMatch[], roundCount = 2): ScheduleDraft => ({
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
});
const at = (d: ScheduleDraft, round: number, w: number) =>
  d.matches.find((m) => m.round === round && m.workshopId === `w${w}`);
const ids = (m: PlannedMatch | undefined) => m?.teams.map((t) => t.teamId);

// 6 équipes, 3 ateliers, 2 tours sans conflit.
const base = () =>
  draftOf([
    rm(1, 1, [1, 2]),
    rm(1, 2, [3, 4]),
    rm(1, 3, [5, 6]),
    rm(2, 1, [1, 3]),
    rm(2, 2, [2, 5]),
    rm(2, 3, [4, 6]),
  ]);
const ctx = {
  teams: [1, 2, 3, 4, 5, 6].map((n) => team(n)),
  workshops: [1, 2, 3].map(workshop),
};
const blocking = (d: ScheduleDraft, c = ctx) =>
  detectConflicts(d, c).filter((x) => x.level === "blocking");

describe("swapTeams", () => {
  it("échange deux équipes de rencontres différentes, original intact", () => {
    const d = base();
    const snapshot = structuredClone(d);
    const out = swapTeams(d, 1, "t1", "t3");
    expect(ids(at(out, 1, 1))).toEqual(["t3", "t2"]);
    expect(ids(at(out, 1, 2))).toEqual(["t1", "t4"]);
    expect(d).toEqual(snapshot);
  });

  it("échange avec une équipe au repos", () => {
    const d = draftOf([rm(1, 1, [1, 2]), rm(1, 2, [3, 4])], 1);
    const out = swapTeams(d, 1, "t1", "t5");
    expect(ids(at(out, 1, 1))).toEqual(["t5", "t2"]);
  });

  it("deux équipes de catégories différentes produisent un CATEGORY_MIX", () => {
    const mixed = {
      teams: [...ctx.teams, team(7, "c2"), team(8, "c2")],
      workshops: ctx.workshops,
    };
    const d = draftOf([rm(1, 1, [1, 2]), rm(1, 2, [7, 8], "c2")], 1);
    expect(blocking(d, mixed)).toEqual([]);
    const out = swapTeams(d, 1, "t1", "t7");
    expect(blocking(out, mixed).map((c) => c.code)).toContain("CATEGORY_MIX");
  });

  it("ne touche pas aux autres tours", () => {
    const out = swapTeams(base(), 1, "t1", "t3");
    expect(ids(at(out, 2, 1))).toEqual(["t1", "t3"]);
  });
});

describe("moveMatch", () => {
  it("déplace vers un atelier libre", () => {
    const d = draftOf([rm(1, 1, [1, 2])], 1);
    const out = moveMatch(d, 1, "w1", "w2");
    expect(ids(at(out, 1, 2))).toEqual(["t1", "t2"]);
    expect(at(out, 1, 1)).toBeUndefined();
    expect(d.matches[0].workshopId).toBe("w1");
  });

  it("échange avec la rencontre d'un atelier occupé", () => {
    const out = moveMatch(base(), 1, "w1", "w2");
    expect(ids(at(out, 1, 2))).toEqual(["t1", "t2"]);
    expect(ids(at(out, 1, 1))).toEqual(["t3", "t4"]);
    expect(out.matches).toHaveLength(6);
  });
});

describe("setRest / pairWithRest", () => {
  it("setRest retire l'équipe ; la rencontre à une équipe disparaît", () => {
    const d = base();
    const out = setRest(d, 1, "t1");
    expect(at(out, 1, 1)).toBeUndefined();
    expect(out.matches).toHaveLength(5);
    expect(d.matches).toHaveLength(6);
  });

  it("setRest sur un trio garde une rencontre à deux équipes, positions refaites", () => {
    const d = draftOf([rm(1, 1, [1, 2, 3])], 1);
    const out = setRest(d, 1, "t1");
    expect(out.matches[0].teams).toEqual([
      { teamId: "t2", position: 1 },
      { teamId: "t3", position: 2 },
    ]);
  });

  it("setRest puis pairWithRest ramène à un planning sans conflit", () => {
    const rested = setRest(base(), 1, "t1");
    // t1 et t2 sont au repos : t1 rejoint t2 sur l'atelier libre.
    const back = pairWithRest(rested, 1, "t1", "w1");
    expect(ids(at(back, 1, 1))?.sort()).toEqual(["t1", "t2"]);
    expect(blocking(back)).toEqual([]);
    // Même diagnostic que le planning d'origine (2 tours : visites incomplètes).
    expect(detectConflicts(back, ctx)).toEqual(detectConflicts(base(), ctx));
  });

  it("pairWithRest avec partenaire explicite", () => {
    const rested = setRest(base(), 1, "t1");
    const out = pairWithRest(rested, 1, "t2", "w1", { partnerId: "t1" });
    expect(ids(at(out, 1, 1))).toEqual(["t2", "t1"]);
  });

  it("pairWithRest ne change rien si l'atelier est occupé ou l'équipe joue", () => {
    const d = base();
    expect(pairWithRest(d, 1, "t1", "w2")).toEqual(d);
    const rested = setRest(d, 1, "t1");
    expect(pairWithRest(rested, 1, "t1", "w2")).toEqual(rested);
  });
});

describe("historique", () => {
  it("applyEdit, undo et redo restaurent exactement", () => {
    const d0 = base();
    const h0: History = { past: [], present: d0, future: [] };
    const h1 = applyEdit(h0, (d) => swapTeams(d, 1, "t1", "t3"));
    const h2 = applyEdit(h1, (d) => setRest(d, 2, "t1"));
    expect(h2.past).toHaveLength(2);
    const u = undo(undo(h2));
    expect(u.present).toEqual(d0);
    expect(u.future).toHaveLength(2);
    const r = redo(redo(u));
    expect(r.present).toEqual(h2.present);
    expect(undo(h0)).toBe(h0);
    expect(redo(h2)).toBe(h2);
  });

  it("une nouvelle édition vide le futur", () => {
    const h0: History = { past: [], present: base(), future: [] };
    const h1 = applyEdit(h0, (d) => swapTeams(d, 1, "t1", "t3"));
    const back = undo(h1);
    const h2 = applyEdit(back, (d) => moveMatch(d, 1, "w1", "w2"));
    expect(h2.future).toEqual([]);
  });
});

describe("éditions — compléments", () => {
  it("swapTeams dans une même rencontre échange les places", () => {
    const out = swapTeams(base(), 1, "t1", "t2");
    expect(ids(at(out, 1, 1))).toEqual(["t2", "t1"]);
    expect(out.matches[0].teams.map((t) => t.position)).toEqual([1, 2]);
  });

  it("moveMatch vers un atelier hors rotation produit un conflit bloquant", () => {
    const off = { ...workshop(4), inRotation: false };
    const c = { ...ctx, workshops: [...ctx.workshops, off] };
    const out = moveMatch(base(), 1, "w1", "w4");
    const found = blocking(out, c);
    expect(found.map((x) => x.code)).toEqual(["WORKSHOP_INVALID"]);
    expect(found[0].workshopId).toBe("w4");
  });

  it("les éditions ne modifient jamais le brouillon d'origine", () => {
    const d = base();
    const snapshot = structuredClone(d);
    moveMatch(d, 1, "w1", "w2");
    moveMatch(d, 1, "w1", "w9");
    setRest(d, 1, "t1");
    pairWithRest(setRest(d, 1, "t1"), 1, "t1", "w1");
    expect(d).toEqual(snapshot);
    const rested = setRest(d, 1, "t1");
    const restedSnapshot = structuredClone(rested);
    pairWithRest(rested, 1, "t1", "w1");
    pairWithRest(rested, 1, "t2", "w1", { partnerId: "t1" });
    expect(rested).toEqual(restedSnapshot);
  });

  it("pairWithRest place une équipe jamais planifiée (catégorie et équipes du contexte)", () => {
    const d = draftOf([rm(1, 2, [3, 4])], 1);
    const known = [3, 4, 5, 6].map((n) => team(n, n >= 5 ? "c2" : "c1"));
    const viaCategory = pairWithRest(d, 1, "t5", "w1", {
      groupId: "c2",
      partnerId: "t6",
    });
    expect(at(viaCategory, 1, 1)).toMatchObject({ groupId: "c2" });
    expect(ids(at(viaCategory, 1, 1))).toEqual(["t5", "t6"]);
    // Sans catégorie ni partenaire : déduits des équipes courantes du contexte.
    const viaTeams = pairWithRest(d, 1, "t5", "w1", { teams: known });
    expect(ids(at(viaTeams, 1, 1))).toEqual(["t5", "t6"]);
    expect(at(viaTeams, 1, 1)?.groupId).toBe("c2");
  });

  it("pairWithRest utilise la catégorie courante, pas celle du brouillon", () => {
    const d = draftOf([rm(1, 2, [3, 4]), rm(2, 1, [1, 2])], 2);
    // t1 est passée en c2 depuis ; t5 (c2) est au repos, jamais planifiée.
    const teams = [team(1, "c2"), team(2), team(3), team(4), team(5, "c2")];
    const out = pairWithRest(d, 1, "t1", "w1", { teams });
    expect(ids(at(out, 1, 1))).toEqual(["t1", "t5"]);
    expect(at(out, 1, 1)?.groupId).toBe("c2");
  });

  it("pairWithRest sans solution renvoie la même référence (le brouillon est inchangé)", () => {
    const d = draftOf([rm(1, 2, [3, 4])], 1);
    expect(pairWithRest(d, 1, "t9", "w1")).toBe(d);
    expect(pairWithRest(d, 1, "t3", "w1")).toBe(d);
  });
});

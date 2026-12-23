import { describe, expect, it, vi } from "vitest";
import type { PlannedMatch, ScheduleBreak, ScheduleDraft, TeamRef } from "@/domain/schedule/types";
import {
  EMPTY_REST_DATA,
  keepsFrozen,
  rebuildRestRuptures,
  restAbsences,
  restBlockingConflicts,
  restFromRounds,
  restPayload,
  restPlan,
  restSnapshotDraft,
  withRestRounds,
  type RestData,
} from "@/lib/schedule/rest-plan";

vi.mock("server-only", () => ({}));
const { toRestData } = await import("@/lib/schedule/load");
const { changeSummary, returnedSentence, roundsSentence } = await import("@/components/schedule/RecalculateRest");

const team = (id: string, categoryId = "c1", status = "confirmed"): TeamRef => ({
  id,
  number: Number(id.slice(1)),
  name: `Équipe ${id}`,
  categoryId,
  groupId: categoryId,
  status,
});
const rot = (round: number, ...ids: string[]): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId: "w1",
  groupId: "c1",
  teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })),
});
const rup = (breakIndex: number, categoryId: string, ...ids: string[]): PlannedMatch => ({
  phase: "rupture",
  breakIndex,
  workshopId: "wr",
  groupId: categoryId,
  teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })),
});
const brk = (afterRound: number, ruptureFormat: ScheduleBreak["ruptureFormat"] = "duels"): ScheduleBreak => ({
  dayIndex: 1,
  afterRound,
  kind: "rupture",
  label: `Rupture ${afterRound}`,
  minutes: 20,
  workshopId: "wr",
  ruptureFormat,
  sortOrder: afterRound,
});
const saved = (matches: PlannedMatch[], breaks: ScheduleBreak[] = []): ScheduleDraft => ({
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 10,
  days: [{ dayIndex: 1, date: "2027-04-10", startTime: "09:00", targetEndTime: null, roundCount: 4, categoryIds: null }],
  breaks,
  matches,
});
const data = (over: Partial<RestData> = {}): RestData => ({ ...EMPTY_REST_DATA, ...over });

// 4 tours, équipes t1 à t4 ; tours 1 et 2 commencés.
const base = saved([rot(1, "t1", "t2"), rot(1, "t3", "t4"), rot(2, "t1", "t3"), rot(3, "t1", "t4"), rot(4, "t2", "t3")]);
const started = data({ lockedRounds: [1], launched: [{ dayIndex: 1, kind: "round", round: 2 }] });
const four = ["t1", "t2", "t3", "t4"].map((id) => team(id));

describe("restPlan", () => {
  it("premier tour recalculable, équipes du calcul et bandeau sur une équipe ajoutée", () => {
    const plan = restPlan(base, [...four, team("t5")], started);
    expect(plan.fromRound).toBe(3);
    expect(plan.added.map((t) => t.id)).toEqual(["t5"]);
    expect(plan.bannerNeeded).toBe(true);
    expect(plan.calcTeams.map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4", "t5"]);
  });

  it("forfait : retiré du calcul, signalé ; rien de changé : pas de bandeau", () => {
    const forfeit = restPlan(base, [team("t1", "c1", "forfeit"), ...four.slice(1)], started);
    expect(forfeit.removed.map((t) => t.id)).toEqual(["t1"]);
    expect(forfeit.calcTeams.map((t) => t.id)).not.toContain("t1");
    expect(forfeit.bannerNeeded).toBe(true);
    expect(restPlan(base, four, started).bannerNeeded).toBe(false);
  });

  it("équipe seule dans sa catégorie : listée à part, sans bandeau", () => {
    const plan = restPlan(base, [...four, team("t9", "c2")], started);
    expect(plan.alone.map((t) => t.id)).toEqual(["t9"]);
    expect(plan.added).toEqual([]);
    expect(plan.bannerNeeded).toBe(false);
  });

  it("équipe revenue : bandeau seulement s'il reste au moins deux tours où sa catégorie joue", () => {
    // t4 ne joue plus après le tour 3.
    const draft = saved([rot(1, "t1", "t4"), rot(2, "t2", "t3"), rot(3, "t1", "t2"), rot(4, "t1", "t2")]);
    const twoLeft = restPlan(draft, four, data({ lockedRounds: [2] }));
    expect(twoLeft.returned.map((t) => t.id)).toEqual(["t3", "t4"]);
    expect(twoLeft.bannerNeeded).toBe(true);
    const oneLeft = restPlan(draft, four, data({ lockedRounds: [3] }));
    expect(oneLeft.returned).toEqual([]);
    expect(oneLeft.bannerNeeded).toBe(false);
  });

  it("liste précédente : instantané publié et rencontres hors blocs libres", () => {
    const draft = saved([...base.matches, rup(0, "c1", "t1", "t2"), rup(1, "c1", "t7")], [brk(2), brk(3, "free")]);
    const plan = restPlan(draft, [...four, team("t7"), team("t8")], data({ ...started, publishedTeamIds: ["t8"] }));
    expect(plan.previousTeamIds.sort()).toEqual(["t1", "t2", "t3", "t4", "t8"]);
    // t7 n'a joué que dans un bloc libre : c'est une équipe ajoutée.
    expect(plan.added.map((t) => t.id)).toEqual(["t7"]);
    expect([...plan.frozenBreaks]).toEqual([1]);
  });

  it("catégorie qualifiée : ses équipes hors du calcul et ses blocs figés", () => {
    const draft = saved([...base.matches, rup(0, "cq", "q1", "q2")], [brk(3)]);
    const teams = [...four, team("q1", "cq"), team("q2", "cq")];
    const plan = restPlan(draft, teams, data({ ...started, qualifiedGroupIds: ["cq"] }));
    expect(plan.calcTeams.map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(plan.frozenBreaks.has(0)).toBe(true);
  });

  it("groupe fusionné dont une catégorie est qualifiée : tout le groupe hors du calcul, ses blocs figés", () => {
    const draft = saved([...base.matches, rup(0, "g", "q1", "m1")], [brk(3)]);
    const teams = [...four, { ...team("q1", "cq"), groupId: "g" }, { ...team("m1", "cm"), groupId: "g" }];
    const plan = restPlan(draft, teams, data({ ...started, qualifiedGroupIds: ["g"] }));
    expect(plan.frozenBreaks.has(0)).toBe(true);
    // Équipes de l'autre catégorie du groupe comprises (déduit des groupes, pas des équipes listées).
    expect(plan.calcTeams.map((t) => t.id)).toEqual(["t1", "t2", "t3", "t4"]);
    expect(restPlan(draft, teams, data(started)).frozenBreaks.has(0)).toBe(false);
  });

  it("forfaits déclarés d'avance perdus : rencontres des tours ≥ F et des blocs non figés", () => {
    const draft = saved(base.matches, [brk(2), brk(3)]);
    const plan = restPlan(
      draft,
      four,
      data({
        ...started,
        lockedBreakIndexes: [1],
        advanceForfeits: [
          { teamId: "t1", phase: "rotation", round: 2, breakIndex: null },
          { teamId: "t2", phase: "rotation", round: 4, breakIndex: null },
          { teamId: "t3", phase: "rupture", round: null, breakIndex: 0 },
          { teamId: "t4", phase: "rupture", round: null, breakIndex: 1 },
        ],
      }),
    );
    expect(plan.lostForfeits.map((f) => f.teamId)).toEqual(["t2", "t3"]);
  });

  it("tous les tours commencés : F nul", () => {
    expect(restPlan(base, four, data({ lockedRounds: [4] })).fromRound).toBeNull();
  });
});

describe("restPayload et instantané", () => {
  const draft = saved(
    [...base.matches, rup(0, "c1", "t1", "t2"), rup(1, "c1", "t3", "t4"), rup(2, "c1", "t1")],
    [brk(2), brk(3), brk(3, "free")],
  );

  it("n'envoie que les tours ≥ F et les blocs de rupture non figés, jamais les blocs libres", () => {
    const payload = restPayload(draft, 3, new Set([1, 2]));
    expect(payload.map((m) => (m.phase === "rotation" ? `r${m.round}` : `b${m.breakIndex}`))).toEqual([
      "r3",
      "r4",
      "b0",
    ]);
    // Bloc libre non déclaré figé : jamais envoyé non plus.
    expect(restPayload(draft, 3, new Set()).some((m) => m.breakIndex === 2)).toBe(false);
  });

  it("rencontres figées comparées par tour, atelier, catégorie et équipes, pas par leur forme exacte", () => {
    const frozen = new Set([1, 2]);
    // Même rencontre relue autrement : horaire de passage explicitement absent, clés dans un autre ordre.
    const reshaped = {
      ...draft,
      matches: draft.matches.map((m) =>
        m.round === 1
          ? { teams: m.teams.map((t) => ({ position: t.position, teamId: t.teamId, plannedAt: undefined })), groupId: m.groupId, workshopId: m.workshopId, round: 1, phase: "rotation" as const }
          : m,
      ),
    };
    expect(keepsFrozen(draft, reshaped, 3, frozen)).toBe(true);
    const otherWorkshop = { ...draft, matches: draft.matches.map((m) => (m.round === 2 ? { ...m, workshopId: "w2" } : m)) };
    expect(keepsFrozen(draft, otherWorkshop, 3, frozen)).toBe(false);
  });

  it("une retouche d'un tour figé est détectée", () => {
    const frozen = new Set([1, 2]);
    const swapped = { ...draft, matches: draft.matches.map((m) => (m.round === 1 ? rot(1, "t2", "t1") : m)) };
    expect(keepsFrozen(draft, swapped, 3, frozen)).toBe(false);
    const later = { ...draft, matches: draft.matches.map((m) => (m.round === 4 ? rot(4, "t1", "t3") : m)) };
    expect(keepsFrozen(draft, later, 3, frozen)).toBe(true);
  });

  it("premier tour des équipes ajoutées, à partir des seules rencontres envoyées", () => {
    const payload = [rot(3, "t1", "t5"), rot(4, "t5", "t2")];
    expect(restFromRounds({ previousTeamIds: ["t1", "t2"] }, payload, 3, { t9: 2 })).toEqual({ t5: 3, t9: 2 });
    expect(restFromRounds({ previousTeamIds: [] }, payload, 1, { t9: 2 })).toEqual({});
    expect(withRestRounds([team("t5"), team("t1")], { t5: 3 })).toEqual([{ ...team("t5"), fromRound: 3 }, team("t1")]);
  });

  it("absences de l'instantané : ouvertes pour une équipe partie, fermées au retour, recopiées si non vides", () => {
    const teams = [team("t1"), team("t2"), team("t3", "c1", "forfeit"), team("t4")];
    const payload = [rot(3, "t1", "t2"), rot(4, "t4", "t2")];
    const plan = { previousTeamIds: ["t1", "t2", "t3", "t4"] };
    expect(restAbsences(plan, teams, payload, 3, { t4: [[2, null]] })).toEqual({ t3: [[3, null]], t4: [[2, 3]] });
    expect(restAbsences(plan, teams, payload, 1, { t4: [[2, null]] })).toEqual({});
    expect(withRestRounds([team("t3"), team("t1"), team("t2")], { t2: 2 }, { t3: [[3, null]], t1: [] })).toEqual([
      { ...team("t3"), absentRounds: [[3, null]] },
      team("t1"),
      { ...team("t2"), fromRound: 2 },
    ]);
  });
});

describe("instantané et conflits de la suite du planning", () => {
  const frozen = new Set<number>([1]);
  const savedDraft = saved([...base.matches, rup(0, "c1", "t1", "t2"), rup(1, "c1", "t3", "t4")], [brk(2), brk(3)]);

  it("instantané : rencontres figées du planning enregistré, jamais celles du brouillon", () => {
    // Saisie restaurée : tour 1 et bloc figé modifiés dans l'onglet, tour 3 retouché.
    const local = {
      ...savedDraft,
      matches: savedDraft.matches.map((m) =>
        m.round === 1 ? rot(1, "t4", "t1") : m.breakIndex === 1 ? rup(1, "c1", "t4", "t3") : m.round === 3 ? rot(3, "t2", "t4") : m,
      ),
    };
    const snap = restSnapshotDraft(savedDraft, local, 3, frozen);
    const key = (m: PlannedMatch) => `${m.phase === "rotation" ? `r${m.round}` : `b${m.breakIndex}`}:${m.teams.map((t) => t.teamId).join("-")}`;
    expect(snap.matches.map(key)).toEqual([
      "r1:t1-t2",
      "r1:t3-t4",
      "r2:t1-t3",
      "r3:t2-t4",
      "r4:t2-t3",
      "b0:t1-t2",
      "b1:t3-t4",
    ]);
    expect(snap.breaks).toBe(savedDraft.breaks);
    expect(keepsFrozen(savedDraft, local, 3, frozen)).toBe(false);
  });

  it("conflit bloquant dans un tour figé ignoré, dans un tour recalculé gardé", () => {
    const teams = [team("t1", "c1", "rejected"), ...four.slice(1)];
    const ctx = { teams, workshops: [{ id: "w1", label: "A", locationLabel: "", ruleType: "versus", durationMinutes: 10, inRotation: true, isRupture: false, ruptureFormat: "together" as const }] };
    // t1 (refusée) a joué les tours 1 et 2, figés : rien ne bloque.
    const past = saved([rot(1, "t1", "t2"), rot(2, "t1", "t3"), rot(3, "t2", "t3")]);
    expect(restBlockingConflicts(past, ctx, 3, new Set())).toEqual([]);
    // Placée au tour 3, recalculé : bloquant.
    const future = saved([rot(1, "t1", "t2"), rot(3, "t1", "t3")]);
    expect(restBlockingConflicts(future, ctx, 3, new Set()).map((c) => c.code)).toEqual(["TEAM_NOT_ELIGIBLE"]);
  });
});

describe("ateliers fermés dans la suite du planning", () => {
  const ws = (id: string, over: object = {}) => ({ id, label: id, locationLabel: "", ruleType: "versus", durationMinutes: 10, inRotation: true, isRupture: false, ruptureFormat: "together" as const, ...over });
  const workshops = [ws("w1"), ws("w2"), ws("wr", { inRotation: false, isRupture: true, ruptureFormat: "duels" })];

  it("une rencontre recalculée sur un atelier fermé est bloquante ; un tour figé n'est pas touché", () => {
    const moved = { ...rot(3, "t1", "t2"), workshopId: "w2" };
    const draft = saved([{ ...rot(1, "t1", "t2"), workshopId: "w2" }, moved, rot(4, "t3", "t4")]);
    const ctx = { teams: four, workshops };
    expect(restBlockingConflicts(draft, ctx, 3, new Set(), [])).toEqual([]);
    const blocking = restBlockingConflicts(draft, ctx, 3, new Set(), ["w2"]);
    expect(blocking.map((c) => [c.code, c.round, c.workshopId])).toEqual([["WORKSHOP_INVALID", 3, "w2"]]);
    expect(blocking[0].message).toContain("fermé");
  });

  it("retouche : aucune rupture reconstruite sur un atelier de rupture fermé", () => {
    const draft = saved([...base.matches, rup(0, "c1", "t1", "t2")], [brk(2)]);
    expect(rebuildRestRuptures(draft, four, new Set(), []).matches.some((m) => m.phase === "rupture")).toBe(true);
    expect(rebuildRestRuptures(draft, four, new Set(), ["wr"]).matches.some((m) => m.phase === "rupture")).toBe(false);
    // Bloc figé sur l'atelier fermé : gardé tel quel.
    expect(rebuildRestRuptures(draft, four, new Set([0]), ["wr"]).matches.filter((m) => m.phase === "rupture")).toEqual([
      rup(0, "c1", "t1", "t2"),
    ]);
  });
});

describe("toRestData", () => {
  it("indices des blocs dans l'ordre du brouillon, résultats, forfaits d'avance, créneaux lancés", () => {
    const breakRow = (id: string, after_round: number) => ({
      id,
      day_index: 1,
      after_round,
      kind: "rupture",
      label: id,
      minutes: 10,
      sort_order: 0,
      workshop_id: "wr",
      rupture_format: "duels",
    });
    const rest = toRestData({
      breaks: [breakRow("b-late", 3), breakRow("b-early", 1)],
      matches: [
        {
          id: "m1",
          phase: "rotation",
          round: 2,
          break_id: null,
          workshop_id: "w1",
          category_id: "c1",
          result_locked: true,
          match_teams: [{ team_id: "t1", position: 1, planned_at: null, match_forfeits: null }],
        },
        {
          id: "m2",
          phase: "rupture",
          round: null,
          break_id: "b-late",
          workshop_id: "wr",
          category_id: "c1",
          result_locked: true,
          match_teams: [{ team_id: "t2", position: 1, planned_at: null, match_forfeits: { team_id: "t2" } }],
        },
      ],
      launched: [{ dayIndex: 1, kind: "round", round: 1 }, { kind: "round" }, "x"],
      workshops: [
        { id: "w1", closed_at: null },
        { id: "w2", closed_at: "2027-04-10T10:00:00Z" },
      ],
      qualifiedUnitIds: ["cq", "cf", "g2"],
      groups: [
        { id: "g", categoryIds: ["cm", "cf"], finalsMerged: false },
        { id: "g2", categoryIds: ["ca", "cb"], finalsMerged: true },
      ],
      teams: [
        { id: "t1", schedule_from_round: null, schedule_absences: [[2, 5], [6, null]] },
        { id: "t2", schedule_from_round: 4, schedule_absences: [] },
      ],
      snapshotTeams: [{ teamId: "t1" }, { nope: 1 }],
    });
    expect(rest).toEqual({
      launched: [{ dayIndex: 1, kind: "round", round: 1, breakIndex: null }],
      lockedRounds: [2],
      lockedBreakIndexes: [1],
      closedWorkshopIds: ["w2"],
      // Catégorie seule, catégorie d'un groupe « première phase seulement », groupe fusionné jusqu'à la fin.
      qualifiedGroupIds: ["cq", "g", "g2"],
      fromRounds: { t2: 4 },
      absences: { t1: [[2, 5], [6, null]] },
      publishedTeamIds: ["t1"],
      advanceForfeits: [{ teamId: "t2", phase: "rupture", round: null, breakIndex: 1 }],
    });
  });
});

describe("textes du bandeau et de la confirmation", () => {
  it("résumé des changements et tours concernés", () => {
    expect(
      changeSummary({
        added: [team("t5")],
        removed: [team("t1", "c1", "forfeit"), team("t2", "c1", "forfeit")],
        returned: [],
      }),
    ).toBe("1 équipe ajoutée, 2 forfaits");
    expect(roundsSentence(5, 8)).toBe(
      "Les tours 5 à 8 vont changer pour toutes les équipes : prévenez-les (écran, annonce).",
    );
    expect(roundsSentence(8, 8)).toBe("Le tour 8 va changer pour toutes les équipes : prévenez-les (écran, annonce).");
  });

  it("équipe revenue : tours sans point depuis son départ", () => {
    expect(returnedSentence(7, [[4, null]])).toBe("revient au tour 7 : aucun point pour les tours 4 à 6.");
    expect(returnedSentence(7, [[1, 2], [6, null]])).toBe("revient au tour 7 : aucun point pour le tour 6.");
    expect(returnedSentence(7, [[1, 2]])).toBe("rejoue à partir du tour 7.");
    expect(returnedSentence(7, undefined)).toBe("rejoue à partir du tour 7.");
  });
});

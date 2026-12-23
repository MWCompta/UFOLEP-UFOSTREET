import { describe, expect, it } from "vitest";
import {
  addedTeamFromRounds,
  firstRecalculableRound,
  frozenBreakIndexes,
  rosterChanges,
  teamAbsences,
  type LaunchedSlot,
} from "@/domain/schedule/rest";
import type { PlannedMatch, ScheduleBreak, ScheduleDraft, TeamRef } from "@/domain/schedule/types";

const day = (dayIndex: number, roundCount: number) => ({
  dayIndex,
  date: `2026-06-${19 + dayIndex}`,
  startTime: "09:00",
  targetEndTime: null,
  roundCount,
  categoryIds: null,
});
const brk = (afterRound: number, over: Partial<ScheduleBreak> = {}): ScheduleBreak => ({
  dayIndex: 1,
  afterRound,
  kind: "pause",
  label: `Bloc ${afterRound}`,
  minutes: 10,
  sortOrder: afterRound,
  ...over,
});
const rot = (round: number, categoryId: string, ...ids: string[]): PlannedMatch => ({
  phase: "rotation",
  round,
  workshopId: "w1",
  groupId: categoryId,
  teams: ids.map((teamId, i) => ({ teamId, position: i + 1 })),
});
const draft = (over: Partial<ScheduleDraft> = {}): ScheduleDraft => ({
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
  roundMinutes: 10,
  days: [day(1, 8)],
  breaks: [],
  matches: [],
  ...over,
});
const team = (id: string, categoryId = "cA", status = "confirmed"): TeamRef => ({
  id,
  number: null,
  name: id,
  categoryId,
  groupId: categoryId,
  status,
});

const roundSlot = (round: number, dayIndex = 1): LaunchedSlot => ({
  dayIndex,
  kind: "round",
  round,
  breakIndex: null,
});
const breakSlot = (breakIndex: number): LaunchedSlot => ({ dayIndex: 1, kind: "break", round: null, breakIndex });
const state = (over: { launched?: LaunchedSlot[]; lockedRounds?: number[]; lockedBreakIndexes?: number[] } = {}) => ({
  launched: [],
  lockedRounds: [],
  lockedBreakIndexes: [],
  ...over,
});
const launched = (...rounds: number[]) => state({ launched: rounds.map((r) => roundSlot(r)) });

describe("firstRecalculableRound", () => {
  it("vaut 1 quand rien n'est figé", () => {
    expect(firstRecalculableRound(draft(), state())).toBe(1);
  });

  it("suit les tours lancés", () => {
    expect(firstRecalculableRound(draft(), launched(1, 2, 3, 4))).toBe(5);
  });

  it("garde figé un tour lancé puis arrêté, sans résultat", () => {
    expect(firstRecalculableRound(draft(), launched(4))).toBe(5);
  });

  it("fige tout ce qui précède un résultat", () => {
    expect(firstRecalculableRound(draft(), state({ lockedRounds: [6] }))).toBe(7);
  });

  it("renvoie null quand tous les tours sont lancés", () => {
    expect(firstRecalculableRound(draft(), launched(1, 2, 3, 4, 5, 6, 7, 8))).toBeNull();
  });

  it("ignore les blocs et les phases finales lancés", () => {
    const s = state({ launched: [breakSlot(0), { dayIndex: 1, kind: "final", round: null, breakIndex: null }] });
    expect(firstRecalculableRound(draft(), s)).toBe(1);
  });

  it("numérote les tours sur plusieurs jours", () => {
    const two = draft({ days: [day(1, 4), day(2, 4)] });
    expect(firstRecalculableRound(two, launched(1, 2, 3, 4))).toBe(5);
  });
});

describe("frozenBreakIndexes", () => {
  const d = draft({
    breaks: [
      brk(2, { kind: "rupture", ruptureFormat: "duels" }),
      brk(3, { kind: "rupture", ruptureFormat: "passages" }),
      brk(4, { kind: "rupture", ruptureFormat: "free" }),
      brk(6, { kind: "rupture", ruptureFormat: "duels" }),
    ],
  });

  it("retient les blocs lancés, avec résultat et au format libre", () => {
    const frozen = frozenBreakIndexes(d, state({ launched: [roundSlot(4), breakSlot(0)], lockedBreakIndexes: [1] }));
    expect([...frozen].sort()).toEqual([0, 1, 2]);
  });
});

describe("rosterChanges", () => {
  const saved = draft({
    matches: [rot(1, "cA", "a1", "a2"), rot(6, "cA", "a1", "a3"), rot(1, "cB", "b1", "b2")],
  });
  const roster = [team("a1"), team("a2"), team("a3"), team("b1", "cB"), team("b2", "cB")];

  it("ne signale rien quand la liste n'a pas changé", () => {
    expect(rosterChanges(saved, roster, [])).toEqual({
      added: [],
      removed: [],
      returned: [],
      alone: [],
      qualifiedTouched: [],
    });
  });

  it("liste les équipes ajoutées, sans les équipes en attente", () => {
    const changes = rosterChanges(saved, [...roster, team("a4", "cA", "present"), team("a5", "cA", "pending")], []);
    expect(changes.added.map((t) => t.id)).toEqual(["a4"]);
  });

  it("ne tient pas pour ajoutée une équipe de la liste précédente", () => {
    const changes = rosterChanges(saved, [...roster, team("a4"), team("a5")], [], 1, ["a4"]);
    expect(changes.added.map((t) => t.id)).toEqual(["a5"]);
  });

  it("liste les équipes forfait placées dans un tour recalculé", () => {
    const teams = roster.map((t) => (t.id === "a3" ? { ...t, status: "forfeit" } : t));
    expect(rosterChanges(saved, teams, [], 5).removed.map((t) => t.id)).toEqual(["a3"]);
  });

  it("ne signale plus une équipe forfait placée seulement dans des tours figés", () => {
    const teams = roster.map((t) => (t.id === "a2" ? { ...t, status: "forfeit" } : t));
    expect(rosterChanges(saved, teams, [], 5).removed).toEqual([]);
    expect(rosterChanges(saved, teams, [], null).removed).toEqual([]);
  });

  it("signale une équipe revenue, absente des tours recalculés où sa catégorie joue", () => {
    // a2 n'a qu'un match au tour 1 ; au tour 6, cA joue sans elle.
    expect(rosterChanges(saved, roster, [], 5).returned.map((t) => t.id)).toEqual(["a2"]);
  });

  it("ne tient pas pour revenue une équipe dont la catégorie ne joue plus", () => {
    expect(rosterChanges(saved, roster, [], 7).returned).toEqual([]);
    expect(rosterChanges(saved, roster, [], null).returned).toEqual([]);
  });

  it("signale une catégorie qualifiée dont une équipe revient, sans la lister", () => {
    const changes = rosterChanges(saved, roster, ["cA"], 5);
    expect(changes.returned).toEqual([]);
    expect(changes.qualifiedTouched).toEqual(["cA"]);
  });

  it("signale un forfait ou un ajout en catégorie qualifiée quand tous les tours sont figés", () => {
    const forfeit = roster.map((t) => (t.id === "a3" ? { ...t, status: "forfeit" } : t));
    expect(rosterChanges(saved, forfeit, ["cA"], null).qualifiedTouched).toEqual(["cA"]);
    expect(rosterChanges(saved, [...roster, team("b3", "cB")], ["cB"], null).qualifiedTouched).toEqual(["cB"]);
  });

  it("signale l'équipe seule dans sa catégorie", () => {
    const changes = rosterChanges(saved, [...roster, team("c1", "cC")], []);
    expect(changes.alone.map((t) => t.id)).toEqual(["c1"]);
  });

  it("signale une catégorie qualifiée changée, sans lister ses équipes", () => {
    const changes = rosterChanges(saved, [...roster, team("a4"), team("b3", "cB")], ["cA", "cC"]);
    expect(changes.added.map((t) => t.id)).toEqual(["b3"]);
    expect(changes.qualifiedTouched).toEqual(["cA"]);
  });
});

describe("addedTeamFromRounds", () => {
  const previous = ["a1", "a2"];
  const next = [rot(5, "cA", "a1", "a4"), rot(6, "cA", "a2", "a3")];

  it("donne le premier tour recalculé aux équipes absentes du planning précédent", () => {
    expect(addedTeamFromRounds(previous, next, 5)).toEqual({ a3: 5, a4: 5 });
  });

  it("ne signale pas l'équipe d'une catégorie impaire au repos pendant tout le passé", () => {
    // F = 2 : a3 était au repos au tour 1 et joue au tour 2 du planning précédent.
    const saved = [rot(1, "cA", "a1", "a2"), rot(2, "cA", "a3", "a1")];
    const ids = saved.flatMap((m) => m.teams.map((t) => t.teamId));
    expect(addedTeamFromRounds(ids, [rot(2, "cA", "a3", "a2")], 2)).toEqual({});
  });

  it("garde le premier tour déjà enregistré, même sans rencontre recalculée", () => {
    const existing = { a2: 3, a9: 4 };
    expect(addedTeamFromRounds([...previous, "a9"], next, 5, existing)).toEqual({ a2: 3, a9: 4, a3: 5, a4: 5 });
  });

  it("avance un premier tour enregistré si l'équipe rejoue plus tôt", () => {
    expect(addedTeamFromRounds(previous, next, 5, { a1: 7 })).toEqual({ a1: 5, a3: 5, a4: 5 });
  });

  it("compte l'équipe au repos à tous les tours recalculés mais placée en rupture", () => {
    const rupture: PlannedMatch = {
      phase: "rupture",
      breakIndex: 0,
      workshopId: "wr",
      groupId: "cA",
      teams: [{ teamId: "a5", position: 1 }],
    };
    expect(addedTeamFromRounds(previous, [rot(8, "cA", "a1", "a2"), rupture], 8)).toEqual({ a5: 8 });
  });

  it("ne donne rien quand tout est recalculé", () => {
    expect(addedTeamFromRounds(previous, next, 1, { a2: 3 })).toEqual({});
  });
});

describe("teamAbsences", () => {
  const t = (id: string, status = "confirmed"): TeamRef => ({ id, number: null, name: id, categoryId: "cA", groupId: "cA", status });

  it("ouvre une absence au premier tour recalculé pour une équipe partie de la liste précédente", () => {
    const teams = [t("a1"), t("a2"), t("a3", "forfeit"), t("a4", "rejected"), t("a5", "forfeit")];
    // a5 : forfait, mais absente du planning précédent (jamais planifiée) : rien.
    expect(teamAbsences(["a1", "a2", "a3", "a4"], teams, [rot(4, "cA", "a1", "a2")], 4)).toEqual({
      a3: [[4, null]],
      a4: [[4, null]],
    });
  });

  it("garde une absence déjà ouverte", () => {
    const teams = [t("a1"), t("a2"), t("a3", "forfeit")];
    const existing = { a3: [[4, null]] as [number, number | null][] };
    expect(teamAbsences(["a1", "a2", "a3"], teams, [rot(6, "cA", "a1", "a2")], 6, existing)).toEqual(existing);
  });

  it("ferme l'absence d'une équipe revenue qui rejoue, au premier tour recalculé", () => {
    const teams = [t("a1"), t("a2"), t("a3", "present")];
    const existing = { a3: [[1, 2], [4, null]] as [number, number | null][] };
    expect(teamAbsences(["a1", "a2", "a3"], teams, [rot(7, "cA", "a1", "a3")], 7, existing)).toEqual({
      a3: [
        [1, 2],
        [4, 7],
      ],
    });
  });

  it("revenue sans rencontre recalculée : l'absence reste ouverte", () => {
    const existing = { a3: [[4, null]] as [number, number | null][] };
    expect(teamAbsences(["a1", "a2", "a3"], [t("a1"), t("a2"), t("a3")], [rot(7, "cA", "a1", "a2")], 7, existing)).toEqual(
      existing,
    );
  });

  it("revenue au tour même où elle est partie : l'absence vide disparaît", () => {
    const existing = { a3: [[4, null]] as [number, number | null][] };
    expect(teamAbsences(["a1", "a3"], [t("a1"), t("a3")], [rot(4, "cA", "a1", "a3")], 4, existing)).toEqual({});
  });

  it("ne donne rien quand tout est recalculé", () => {
    const existing = { a3: [[4, null]] as [number, number | null][] };
    expect(teamAbsences(["a1", "a3"], [t("a1"), t("a3", "forfeit")], [rot(1, "cA", "a1", "a2")], 1, existing)).toEqual({});
  });
});

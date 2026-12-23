import { describe, expect, it } from "vitest";
import { createRequestGate } from "@/lib/results/polling";
import {
  mergeDraw,
  settledCategories,
  storyRule,
  tableCells,
  tableColumns,
  tiedGroups,
  type TableCell,
  type TableResults,
} from "@/lib/results/table";
import type { StandingRow } from "@/domain/ranking/standings";
import { snapshot } from "../fixtures/ranking-snapshot";

const sm = (matchId: string, round: number | null, workshopId: string, categoryId: string, teamIds: string[]) => ({
  matchId,
  phase: round === null ? ("rupture" as const) : ("rotation" as const),
  round,
  breakIndex: round === null ? 0 : null,
  workshopId,
  categoryId,
  teamIds,
});

const team = (teamId: string, points: number, forfeit = false, outcome: "win" | "loss" = "win") => ({
  teamId,
  score: null,
  points,
  outcome: forfeit ? ("loss" as const) : outcome,
  goalsFor: null,
  goalsAgainst: null,
  forfeit,
  card: null,
  success: null,
  place: null,
  winner: null,
  coachDuelWon: null,
});

const result = (matchId: string, teams: ReturnType<typeof team>[]) => ({
  matchId,
  phase: "rotation" as const,
  round: 1,
  breakIndex: null,
  workshopId: "w1",
  categoryId: "cA",
  updatedAt: "2026-06-20T07:12:00Z",
  version: 1,
  enteredBy: "Léa",
  enteredAt: "2026-06-20T07:12:00Z",
  teams,
});

function data(over: Partial<TableResults> = {}): TableResults {
  return {
    matches: [
      sm("m1", 1, "w1", "cA", ["t1", "t2"]),
      sm("m2", 1, "w2", "cA", ["t3", "t4"]),
      sm("m3", 2, "w1", "cA", ["t3", "t1"]),
      sm("m4", 4, "w3", "cB", ["t6", "t8"]),
      sm("mr", null, "wr", "cA", ["t1", "t4"]),
    ],
    results: [],
    corrections: [],
    teamStatus: {},
    forfeitSince: {},
    ...over,
  };
}

// Jour 1 : T1 07:00-07:10Z, T2 07:10-07:20Z, T3 07:20-07:30Z, rupture 07:30-07:50Z.
const at = (iso: string) => new Date(iso);
const cell = (cells: ReturnType<typeof tableCells>, id: string) => cells.find((c) => c.matchId === id);

describe("tableCells", () => {
  it("rencontre sans résultat terminée → missing ; en cours → ongoing ; pas commencée → upcoming", () => {
    const cells = tableCells(snapshot, data(), at("2026-06-20T07:15:00Z"));
    expect(cell(cells, "m1")).toMatchObject({
      dayIndex: 1,
      round: 1,
      breakIndex: null,
      workshopId: "w1",
      state: "missing",
    });
    expect(cell(cells, "m3")).toMatchObject({ dayIndex: 1, round: 2, state: "ongoing" });
    expect(cell(cells, "m4")).toMatchObject({ dayIndex: 2, round: 4, state: "upcoming" });
    expect(cell(cells, "mr")).toMatchObject({ dayIndex: 1, round: null, breakIndex: 0, workshopId: "wr" });
  });

  it("résultat saisi → saved ; avec au moins une correction → corrected", () => {
    const cells = tableCells(
      snapshot,
      data({
        results: [
          result("m1", [team("t1", 4), team("t2", 2, false, "loss")]),
          result("m2", [team("t3", 4), team("t4", 2)]),
        ],
        corrections: [
          { matchId: "m2", at: "2026-06-20T07:40:00Z", author: "Table", reason: "Erreur", before: {}, after: {} },
        ],
      }),
      at("2026-06-20T08:00:00Z"),
    );
    expect(cell(cells, "m1")?.state).toBe("saved");
    expect(cell(cells, "m2")?.state).toBe("corrected");
  });

  it("forfait → forfeit, équipes forfait listées ; correction prioritaire", () => {
    const cells = tableCells(
      snapshot,
      data({
        results: [
          result("m1", [team("t1", 0, true), team("t2", 4)]),
          result("m2", [team("t3", 0, true), team("t4", 0, true)]),
          result("m3", [team("t3", 0, true), team("t1", 4)]),
        ],
        corrections: [{ matchId: "m3", at: "2026-06-20T07:40:00Z", author: null, reason: null, before: {}, after: {} }],
      }),
      at("2026-06-20T08:00:00Z"),
    );
    expect(cell(cells, "m1")).toMatchObject({ state: "forfeit", forfeitTeamIds: ["t1"] });
    expect(cell(cells, "m2")).toMatchObject({ state: "forfeit", forfeitTeamIds: ["t3", "t4"] });
    expect(cell(cells, "m3")).toMatchObject({ state: "corrected", forfeitTeamIds: ["t3"] });
  });

  it("vainqueur par forfait lui-même forfait avant la rencontre → à vérifier (double forfait)", () => {
    const cells = tableCells(
      snapshot,
      data({
        results: [
          result("m3", [team("t3", 0, true), team("t1", 4)]),
          result("m1", [team("t1", 0, true), team("t2", 4)]),
        ],
        teamStatus: { t1: "forfeit", t3: "forfeit" },
        forfeitSince: { t1: "2026-06-20T07:05:00Z", t3: "2026-06-20T07:00:00Z" },
      }),
      at("2026-06-20T07:06:00Z"),
    );
    // m3 (tour 2, 07:10) : t1 gagne par forfait alors que t1 est forfait depuis 07:05.
    expect(cell(cells, "m3")?.check).toBe(true);
    expect(cell(cells, "m1")?.check).toBe(false);
    // Réenregistré en double forfait (settleForfeitDuels) : plus rien à vérifier.
    const settled = tableCells(
      snapshot,
      data({
        results: [result("m3", [team("t3", 0, true), team("t1", 0, true)])],
        corrections: [{ matchId: "m3", at: "2026-06-20T07:06:00Z", author: null, reason: null, before: {}, after: {} }],
        teamStatus: { t1: "forfeit", t3: "forfeit" },
        forfeitSince: { t1: "2026-06-20T07:05:00Z", t3: "2026-06-20T07:00:00Z" },
      }),
      at("2026-06-20T07:06:00Z"),
    );
    expect(cell(settled, "m3")).toMatchObject({ check: false, forfeitTeamIds: ["t3", "t1"] });
  });

  it("équipe déclarée forfait pendant le créneau, rencontre non saisie → à vérifier", () => {
    const cells = tableCells(
      snapshot,
      data({
        teamStatus: { t3: "forfeit", t4: "forfeit" },
        // Déclarés à 07:12 : pendant le tour 2 (07:10-07:20), après le tour 1 (07:00-07:10).
        forfeitSince: { t3: "2026-06-20T07:12:00Z", t4: "2026-06-20T07:12:00Z" },
      }),
      at("2026-06-20T07:15:00Z"),
    );
    expect(cell(cells, "m3")?.check).toBe(true);
    // m2 (tour 1, terminé à 07:10) : forfait déclaré après la rencontre, rien à signaler.
    expect(cell(cells, "m2")?.check).toBe(false);
    const saved = tableCells(
      snapshot,
      data({
        results: [result("m3", [team("t3", 1, false, "loss"), team("t1", 4)])],
        teamStatus: { t3: "forfeit" },
        forfeitSince: { t3: "2026-06-20T07:12:00Z" },
      }),
      at("2026-06-20T07:15:00Z"),
    );
    expect(cell(saved, "m3")?.check).toBe(false);
  });

  it("rencontre hors instantané ignorée", () => {
    const cells = tableCells(
      snapshot,
      data({ matches: [sm("mx", 9, "w1", "cA", ["t1", "t2"])] }),
      at("2026-06-20T08:00:00Z"),
    );
    expect(cells).toEqual([]);
  });
});

describe("tableColumns", () => {
  it("tours et ruptures du jour dans l'ordre du déroulé", () => {
    expect(tableColumns(snapshot, 1).map((c) => c.key)).toEqual(["r1", "r2", "r3", "b0"]);
    expect(tableColumns(snapshot, 2).map((c) => c.label)).toEqual(["Tour 4", "Tour 5"]);
  });
});

describe("tiedGroups", () => {
  const row = (teamId: string, rank: number): StandingRow => ({
    rank,
    teamId,
    number: null,
    name: teamId,
    points: 0,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    bonus: 0,
    goalDiff: 0,
    goalsFor: 0,
    forfeit: false,
  });
  const standings = { cA: [row("t1", 1), row("t2", 2), row("t3", 2), row("t4", 4)], cB: [row("t5", 1), row("t6", 1)] };

  it("équipes au même rang, si le tirage figure dans les critères", () => {
    expect(tiedGroups(standings, ["points", "draw"])).toEqual([
      { categoryId: "cA", rank: 2, teamIds: ["t2", "t3"] },
      { categoryId: "cB", rank: 1, teamIds: ["t5", "t6"] },
    ]);
    expect(tiedGroups(standings, ["points"])).toEqual([]);
  });
});

describe("mergeDraw", () => {
  it("remplace l'ordre du groupe, garde les autres équipes tirées", () => {
    expect(mergeDraw(["t5", "t2", "t3", "t6"], ["t3", "t2"])).toEqual(["t5", "t6", "t3", "t2"]);
    expect(mergeDraw([], ["t1", "t2"])).toEqual(["t1", "t2"]);
  });
});

describe("storyRule", () => {
  it("barème contract de l'atelier 11 Story, sinon barème par défaut", () => {
    const rules = new Map([
      ["ws", { type: "contract" as const, fulfilled: 8, failed: 1 }],
      ["w1", { type: "versus" as const, win: 4, draw: 2, loss: 1 }],
    ]);
    expect(
      storyRule(
        [
          { id: "w1", label: "Foot" },
          { id: "ws", label: "11 Story Insta" },
        ],
        rules,
      ),
    ).toEqual({
      type: "contract",
      fulfilled: 8,
      failed: 1,
    });
    expect(storyRule([{ id: "w1", label: "Foot" }], rules)).toEqual({ type: "contract", fulfilled: 6, failed: 0 });
  });
});

describe("settledCategories", () => {
  it("catégorie dont toutes les rencontres sont saisies seulement", () => {
    const base = { dayIndex: 1, phase: "rotation" as const, round: 1, breakIndex: null, workshopId: "w1" };
    const c = (matchId: string, categoryId: string, state: TableCell["state"]): TableCell => ({
      ...base,
      matchId,
      categoryId,
      state,
      start: "",
      end: "",
      forfeitTeamIds: [],
      check: false,
    });
    const settled = settledCategories([
      c("a", "cA", "saved"),
      c("b", "cA", "corrected"),
      c("c", "cA", "forfeit"),
      c("d", "cB", "saved"),
      c("e", "cB", "upcoming"),
      c("f", "cC", "ongoing"),
      c("g", "cD", "missing"),
    ]);
    expect([...settled]).toEqual(["cA"]);
  });

  it("atelier fermé : ses rencontres non saisies ne bloquent pas le tirage (elles ne comptent pas)", () => {
    const c = (matchId: string, workshopId: string, state: TableCell["state"]): TableCell => ({
      dayIndex: 1,
      phase: "rotation",
      round: 1,
      breakIndex: null,
      workshopId,
      matchId,
      categoryId: "cA",
      state,
      start: "",
      end: "",
      forfeitTeamIds: [],
      check: false,
    });
    const cells = [c("a", "w1", "saved"), c("b", "w2", "missing"), c("c", "w2", "upcoming")];
    expect([...settledCategories(cells)]).toEqual([]);
    expect([...settledCategories(cells, ["w2"])]).toEqual(["cA"]);
    // Catégorie dont toutes les rencontres sont sur un atelier fermé : rien à départager, absente.
    expect([...settledCategories([c("d", "w2", "missing")], ["w2"])]).toEqual([]);
  });
});

describe("createRequestGate", () => {
  it("seule la dernière lecture lancée est appliquée ; occupée tant qu'une lecture est en cours", () => {
    const gate = createRequestGate();
    expect(gate.busy()).toBe(false);
    const poll = gate.start();
    const afterSave = gate.start();
    expect(gate.busy()).toBe(true);
    // La lecture d'après l'enregistrement répond d'abord : appliquée.
    expect(gate.finish(afterSave)).toBe(true);
    expect(gate.busy()).toBe(true);
    // La lecture périodique plus ancienne répond ensuite : ignorée.
    expect(gate.finish(poll)).toBe(false);
    expect(gate.busy()).toBe(false);
    expect(gate.finish(gate.start())).toBe(true);
  });
});

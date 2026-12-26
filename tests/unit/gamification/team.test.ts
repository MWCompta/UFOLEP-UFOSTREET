import { describe, expect, it } from "vitest";
import { countedResults, hasResultFor, plannedCount, slotIndex, teamFinished, teamSequence } from "@/domain/gamification/sequence";
import { simpleTeamChallenges } from "@/domain/gamification/team";
import type { GamificationInput, TeamChallengeCode } from "@/domain/gamification/types";
import type { PublicResults } from "@/lib/results/schemas";
import { buildInput, type FixtureSpec, type SlotKey } from "./fixture";

/** Un caractère par créneau : W, D, L, N (sans issue) ou « . » (pas encore de résultat). */
function duel(
  outcomes: string,
  opts: Partial<FixtureSpec> & { slots?: SlotKey[]; scores?: (number | null)[]; conceded?: number[] } = {},
): GamificationInput {
  const { slots = [...outcomes].map((_, i): SlotKey => `r${i + 1}`), scores, conceded, ...over } = opts;
  const inverse = { W: "L", L: "W", D: "D", N: "N" } as const;
  return buildInput({
    teams: [{ id: "A" }, { id: "B" }],
    slots,
    matches: slots.map((slot) => ({ slot, workshop: "foot", teams: ["A", "B"] })),
    results: [...outcomes].flatMap((c, i) => {
      if (c === ".") return [];
      const o = c as keyof typeof inverse;
      const goals: Record<string, number> = {};
      if (scores?.[i] != null) goals.A = scores[i]!;
      if (conceded?.[i] != null) goals.B = conceded[i];
      return [{ slot: slots[i], workshop: "foot", outcomes: { A: o, B: inverse[o] }, goals }];
    }),
    ...over,
  });
}

const state = (i: GamificationInput, t: string, code: TeamChallengeCode) =>
  simpleTeamChallenges(i, t).find((c) => c.code === code)!.state;

describe("défis d'équipe simples", () => {
  it("état initial : tout pending, dans l'ordre des codes", () => {
    const all = simpleTeamChallenges(duel("...."), "A");
    expect(all.map((c) => c.code)).toEqual([
      "serie",
      "invaincus",
      "equilibristes",
      "muraille",
      "rebond",
      "finisseurs",
      "briseurs",
      "tir_groupe",
      "demarrage",
    ]);
    expect(all.every((c) => c.state === "pending")).toBe(true);
  });

  it("serie : W W N W → won (none sauté)", () => {
    expect(state(duel("WWNW."), "A", "serie")).toBe("won");
  });

  it("serie : W W L W, tout joué → failed", () => {
    expect(state(duel("WWLW"), "A", "serie")).toBe("failed");
    expect(state(duel("WWLW."), "A", "serie")).toBe("pending");
  });

  it("invaincus : W D W fin → won ; W L W → failed dès la défaite", () => {
    expect(state(duel("WDW"), "A", "invaincus")).toBe("won");
    expect(state(duel("WDW."), "A", "invaincus")).toBe("pending");
    expect(state(duel("WL."), "A", "invaincus")).toBe("failed");
  });

  it("invaincus : 2 rencontres seulement, fin → failed", () => {
    expect(state(duel("WWN"), "A", "invaincus")).toBe("failed");
  });

  it("equilibristes : D D W fin → won ; D W W fin → failed", () => {
    expect(state(duel("DDW"), "A", "equilibristes")).toBe("won");
    expect(state(duel("DWW"), "A", "equilibristes")).toBe("failed");
    expect(state(duel("DD."), "A", "equilibristes")).toBe("pending");
    expect(state(duel("DDN"), "A", "equilibristes")).toBe("failed");
  });

  it("muraille : 0 but encaissé à r1, r3, r4 (pas de suite) → won dès r4", () => {
    const i = duel("WLWW.", { scores: [1, 0, 1, 1], conceded: [0, 2, 0, 0] });
    expect(state(i, "A", "muraille")).toBe("won");
    const before = duel("WLW..", { scores: [1, 0, 1], conceded: [0, 2, 0] });
    expect(state(before, "A", "muraille")).toBe("pending");
  });

  it("muraille : sans score, rien ne compte → failed à la fin", () => {
    expect(state(duel("WWW"), "A", "muraille")).toBe("failed");
  });

  it("rebond : L W L W → won ; L W seul puis fin → failed", () => {
    expect(state(duel("LWLW."), "A", "rebond")).toBe("won");
    expect(state(duel("LNWLNW."), "A", "rebond")).toBe("won");
    expect(state(duel("LWDD"), "A", "rebond")).toBe("failed");
    expect(state(duel("LWDD."), "A", "rebond")).toBe("pending");
  });

  it("finisseurs : L W W W fin → won ; W W W L fin → failed ; avant la fin → pending", () => {
    expect(state(duel("LWWW"), "A", "finisseurs")).toBe("won");
    expect(state(duel("WWWL"), "A", "finisseurs")).toBe("failed");
    expect(state(duel("LWWW."), "A", "finisseurs")).toBe("pending");
    expect(state(duel("WW"), "A", "finisseurs")).toBe("failed");
  });

  it("briseurs : ruptures b0 W, b1 W → won ; une seule rupture → failed à la fin", () => {
    expect(state(duel("LWW", { slots: ["r1", "b0", "b1"] }), "A", "briseurs")).toBe("won");
    expect(state(duel("WW.", { slots: ["r1", "b0", "b1"] }), "A", "briseurs")).toBe("pending");
    expect(state(duel("WW", { slots: ["r1", "b0"] }), "A", "briseurs")).toBe("failed");
  });

  it("briseurs : une rupture non gagnée → failed tout de suite", () => {
    expect(state(duel("WD.", { slots: ["r1", "b0", "b1"] }), "A", "briseurs")).toBe("failed");
    expect(state(duel("WN.", { slots: ["r1", "b0", "b1"] }), "A", "briseurs")).toBe("failed");
  });

  it("tir_groupe : scores 2,1,3 → won à la fin ; 2,0,3 → failed dès le 0", () => {
    expect(state(duel("WWW", { scores: [2, 1, 3] }), "A", "tir_groupe")).toBe("won");
    expect(state(duel("WWW.", { scores: [2, 1, 3] }), "A", "tir_groupe")).toBe("pending");
    expect(state(duel("WL..", { scores: [2, 0] }), "A", "tir_groupe")).toBe("failed");
    expect(state(duel("WWW", { scores: [2, null, 3] }), "A", "tir_groupe")).toBe("failed");
  });

  it("demarrage : W W → won ; W L → failed ; 1 rencontre → pending", () => {
    expect(state(duel("WW.."), "A", "demarrage")).toBe("won");
    expect(state(duel("NWNW."), "A", "demarrage")).toBe("won");
    expect(state(duel("WL.."), "A", "demarrage")).toBe("failed");
    expect(state(duel("W..."), "A", "demarrage")).toBe("pending");
    expect(state(duel("D..."), "A", "demarrage")).toBe("failed");
  });

  it("ordre de la timeline, pas l'ordre du tableau des résultats", () => {
    // Timeline : r1 L, r2 W, r3 W ; résultats fournis r3, r1, r2.
    const i = duel("LWW");
    const [r1, r2, r3] = i.results.results;
    i.results.results = [r3, r1, r2];
    expect(teamSequence(i, "A").map((e) => e.result.round)).toEqual([1, 2, 3]);
    expect(state(i, "A", "demarrage")).toBe("failed");
  });

  it("rencontre avec forfait ignorée (victoire par forfait ne compte pas)", () => {
    const i = duel("WWW");
    i.results.results[2].teams[1].forfeit = true;
    expect(teamSequence(i, "A")).toHaveLength(2);
    expect(teamFinished(i, "A")).toBe(true);
    expect(state(i, "A", "serie")).toBe("failed");
  });

  it("atelier fermé : ni compté ni prévu", () => {
    const i = duel("WWW", { closedWorkshops: ["foot"] });
    expect(countedResults(i)).toEqual([]);
    expect(plannedCount(i, "A")).toBe(0);
  });

  it("slotIndex : position dans la timeline, -1 si absent", () => {
    const i = duel("WW", { slots: ["r1", "b0"] });
    expect(slotIndex(i.snapshot, { phase: "rupture", round: null, breakIndex: 0 })).toBe(1);
    expect(slotIndex(i.snapshot, { phase: "rotation", round: 9, breakIndex: null })).toBe(-1);
  });

  it("équipe fromRound : 2 rencontres prévues, 2 jouées → finished", () => {
    const i = buildInput({
      teams: [{ id: "A" }, { id: "B" }, { id: "C" }],
      slots: ["r1", "r2", "r3"],
      matches: [
        { slot: "r1", workshop: "foot", teams: ["A", "B"] },
        { slot: "r2", workshop: "foot", teams: ["A", "C"] },
        { slot: "r3", workshop: "foot", teams: ["B", "C"] },
      ],
      results: [
        { slot: "r2", workshop: "foot", outcomes: { A: "L", C: "W" } },
        { slot: "r3", workshop: "foot", outcomes: { B: "L", C: "W" } },
      ],
    });
    expect(plannedCount(i, "C")).toBe(2);
    expect(teamFinished(i, "C")).toBe(true);
    expect(teamFinished(i, "A")).toBe(false);
    expect(state(i, "C", "demarrage")).toBe("won");
  });

  it("closed : rencontres manquantes, évalué sur ce qui est joué, rien pending", () => {
    const i = duel("WDW..", { closed: true });
    expect(state(i, "A", "invaincus")).toBe("won");
    expect(simpleTeamChallenges(i, "A").some((c) => c.state === "pending")).toBe(false);
  });

  it("équipe forfait : tous failed", () => {
    const i = duel("WWW.", { status: { A: "forfeit" } });
    expect(simpleTeamChallenges(i, "A").every((c) => c.state === "failed")).toBe(true);
  });

  it("match libre de rupture : ne remplace pas une rencontre prévue non jouée", () => {
    const planned: SlotKey[] = ["r1", "r2", "r3", "r4", "r5"];
    const i = buildInput({
      teams: [{ id: "A" }, { id: "B" }],
      slots: ["r1", "r2", "b0", "r3", "r4", "r5"],
      matches: planned.map((slot) => ({ slot, workshop: "foot", teams: ["A", "B"] })),
      results: (["r1", "r2", "b0", "r3", "r4"] as const).map((slot) => ({
        slot,
        workshop: "foot",
        outcomes: { A: "W" as const, B: "L" as const },
      })),
    });
    expect(teamSequence(i, "A")).toHaveLength(5);
    expect(hasResultFor(i, i.snapshot.matches[4])).toBe(false);
    expect(teamFinished(i, "A")).toBe(false);
    for (const code of ["invaincus", "equilibristes", "finisseurs", "briseurs", "tir_groupe"] as const) {
      expect(state(i, "A", code)).toBe("pending");
    }
  });

  it("résultat d'une autre paire sur le même créneau et le même atelier : rencontre toujours attendue", () => {
    const i = buildInput({
      teams: [{ id: "A" }, { id: "B" }, { id: "C" }, { id: "D" }],
      slots: ["b0"],
      matches: [
        { slot: "b0", workshop: "foot", teams: ["A", "B"] },
        { slot: "b0", workshop: "foot", teams: ["C", "D"] },
      ],
      results: [{ slot: "b0", workshop: "foot", outcomes: { C: "W", D: "L" } }],
    });
    expect(teamFinished(i, "A")).toBe(false);
    expect(teamFinished(i, "C")).toBe(true);
  });

  it("trou : r1 manquant, r2 W, r3 W → demarrage pending", () => {
    expect(state(duel(".WW."), "A", "demarrage")).toBe("pending");
  });

  it("trou : une défaite sûrement parmi les 2 premières → demarrage failed", () => {
    expect(state(duel(".LW."), "A", "demarrage")).toBe("failed");
    expect(state(duel("L.W."), "A", "demarrage")).toBe("failed");
    expect(state(duel("..L."), "A", "demarrage")).toBe("pending");
  });

  it("trou : W, trou, W, W → serie pas encore acquise", () => {
    expect(state(duel("W.WW"), "A", "serie")).toBe("pending");
    expect(state(duel("W.WWW"), "A", "serie")).toBe("won");
  });

  it("trou : interrompt aussi le rebond", () => {
    expect(state(duel("L.WLW."), "A", "rebond")).toBe("pending");
    expect(state(duel("LWL.W."), "A", "rebond")).toBe("pending");
  });

  it("closed : une rencontre jamais saisie n'est plus un trou", () => {
    const i = duel(".WW", { closed: true });
    expect(state(i, "A", "demarrage")).toBe("won");
    expect(state(duel("W.WW", { closed: true }), "A", "serie")).toBe("won");
  });

  it("seules rencontres prévues sur un atelier fermé : tous failed", () => {
    const i = duel("....", { closedWorkshops: ["foot"] });
    expect(simpleTeamChallenges(i, "A").every((c) => c.state === "failed")).toBe(true);
  });

  it("PublicResults convient tel quel comme résultats d'entrée", () => {
    const accepts = (r: PublicResults): GamificationInput["results"] => r;
    expect(accepts).toBeTypeOf("function");
  });
});

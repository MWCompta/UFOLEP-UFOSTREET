import { describe, expect, it } from "vitest";
import { bestAttack } from "@/domain/gamification/best-attack";
import type { GamificationInput } from "@/domain/gamification/types";
import { buildInput, type FixtureSpec } from "./fixture";

type Res = FixtureSpec["results"][number];
const match = (slot: Res["slot"], workshop: string, a: string, ga: number, b: string, gb: number): Res => ({
  slot,
  workshop,
  outcomes: { [a]: ga > gb ? "W" : ga < gb ? "L" : "D", [b]: gb > ga ? "W" : gb < ga ? "L" : "D" },
  goals: { [a]: ga, [b]: gb },
});

/** Tournoi dont chaque résultat est prévu au planning (sauf `pending`, prévus sans résultat). */
function tournament(results: Res[], extra: Partial<FixtureSpec> = {}, pending: FixtureSpec["matches"] = []) {
  const teams = [...new Set([...results.flatMap((r) => Object.keys(r.outcomes)), ...pending.flatMap((m) => m.teams)])];
  return buildInput({
    teams: teams.map((id) => ({ id })),
    slots: ["r1", "r2", "r3"],
    matches: [...results.map((r) => ({ slot: r.slot, workshop: r.workshop, teams: Object.keys(r.outcomes) })), ...pending],
    results,
    ...extra,
  });
}

const stateOf = (input: GamificationInput, teamId: string, workshopId = "foot") =>
  bestAttack(input)[teamId]?.find((c) => c.workshopId === workshopId)?.state;

describe("meilleure attaque de l'atelier", () => {
  it("moyenne sur 2 rencontres du même atelier : A (3+1)/2=2 > B 1.5 → A won, B failed", () => {
    const input = tournament([match("r1", "foot", "A", 3, "C", 0), match("r2", "foot", "A", 1, "B", 2), match("r3", "foot", "B", 1, "C", 0)]);
    expect(stateOf(input, "A")).toBe("won");
    expect(stateOf(input, "B")).toBe("failed");
    expect(stateOf(input, "C")).toBe("failed");
  });

  it("égalité de moyenne → partagé (deux won)", () => {
    const input = tournament([match("r1", "foot", "A", 2, "B", 2), match("r2", "foot", "A", 2, "C", 1)]);
    expect([stateOf(input, "A"), stateOf(input, "B"), stateOf(input, "C")]).toEqual(["won", "won", "failed"]);
  });

  it("atelier pas fini pour le groupe → tous pending ; tournoi clos → évalué sur le joué", () => {
    const results = [match("r1", "foot", "A", 3, "B", 0)];
    const pending: FixtureSpec["matches"] = [{ slot: "r2", workshop: "foot", teams: ["C", "D"] }];
    const input = tournament(results, {}, pending);
    for (const id of ["A", "B", "C", "D"]) expect(stateOf(input, id)).toBe("pending");
    const closed = tournament(results, { closed: true }, pending);
    expect(["A", "B", "C", "D"].map((id) => stateOf(closed, id))).toEqual(["won", "failed", "failed", "failed"]);
  });

  it("une rencontre libre ne remplace pas une rencontre prévue", () => {
    const input = tournament([match("r1", "foot", "A", 3, "B", 0)], {}, [{ slot: "r2", workshop: "foot", teams: ["A", "B"] }]);
    input.results.results.push({ ...input.results.results[0], phase: "rupture", round: null, breakIndex: 0 });
    expect(stateOf(input, "A")).toBe("pending");
  });

  it("moyenne max 0 → personne (tous failed)", () => {
    const input = tournament([match("r1", "foot", "A", 0, "B", 0)]);
    expect([stateOf(input, "A"), stateOf(input, "B")]).toEqual(["failed", "failed"]);
  });

  it("rencontre avec forfait ignorée ; équipe forfait hors concours", () => {
    const forfeited = { ...match("r2", "foot", "A", 9, "C", 0), forfeit: ["C"] };
    const input = tournament([match("r1", "foot", "A", 1, "B", 2), forfeited, match("r3", "foot", "D", 5, "B", 2)], {
      status: { D: "forfeit" },
    });
    expect(stateOf(input, "B")).toBe("won");
    expect(stateOf(input, "A")).toBe("failed");
    expect(stateOf(input, "D")).toBe("failed");
  });

  it("atelier hors scoredWorkshopIds ou fermé → aucun élément", () => {
    const input = tournament([match("r1", "foot", "A", 3, "B", 0), match("r2", "coop", "A", 1, "B", 0)]);
    input.scoredWorkshopIds = ["foot"];
    expect(bestAttack(input).A.map((c) => c.workshopId)).toEqual(["foot"]);
    input.live!.closedWorkshopIds = ["foot"];
    expect(bestAttack(input).A).toEqual([]);
  });

  it("une ligne par atelier à score de l'équipe", () => {
    const input = tournament([match("r1", "foot", "A", 3, "B", 0), match("r2", "basket", "A", 1, "C", 2)]);
    expect(bestAttack(input).A).toEqual([
      { code: "meilleure_attaque", workshopId: "foot", state: "won" },
      { code: "meilleure_attaque", workshopId: "basket", state: "failed" },
    ]);
    expect(bestAttack(input).B.map((c) => c.workshopId)).toEqual(["foot"]);
  });

  it("groupes séparés : un vainqueur par groupe", () => {
    const input = tournament([match("r1", "foot", "A", 5, "B", 0), match("r1", "foot", "C", 1, "D", 0)], {
      teams: [{ id: "A" }, { id: "B" }, { id: "C", group: "g2" }, { id: "D", group: "g2" }],
    });
    expect(["A", "B", "C", "D"].map((id) => stateOf(input, id))).toEqual(["won", "failed", "won", "failed"]);
  });
});

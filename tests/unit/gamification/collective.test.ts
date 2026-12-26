import { describe, expect, it } from "vitest";
import { collectiveChallenges, progress } from "@/domain/gamification/collective";
import type { CollectiveCode, GamificationInput } from "@/domain/gamification/types";
import { buildInput, type FixtureSpec, type SlotKey } from "./fixture";

const state = (input: GamificationInput, code: CollectiveCode) =>
  collectiveChallenges(input).find((c) => c.code === code)!.state;

/** Deux équipes, deux tours, un atelier : chacune gagne une fois si les deux sont joués. */
function duel(over: Partial<FixtureSpec> = {}): FixtureSpec {
  return {
    teams: [{ id: "A" }, { id: "B" }],
    slots: ["r1", "r2"],
    matches: [
      { slot: "r1", workshop: "w1", teams: ["A", "B"] },
      { slot: "r2", workshop: "w1", teams: ["A", "B"] },
    ],
    results: [],
    ...over,
  };
}
const res = (slot: SlotKey, a: "W" | "L" | "D", b: "W" | "L" | "D", forfeit?: string[]) => ({
  slot,
  workshop: "w1",
  outcomes: { A: a, B: b },
  forfeit,
});

it("défis dans l'ordre attendu", () => {
  expect(collectiveChallenges(buildInput(duel())).map((c) => c.code)).toEqual([
    "personne_banc",
    "zero_forfait",
    "dans_les_temps",
    "tous_presents",
    "suspense",
  ]);
});

it("état initial : rien n'est acquis ni raté", () => {
  const input = buildInput(duel());
  expect(collectiveChallenges(input).map((c) => c.state)).toEqual([
    "pending",
    "pending",
    "pending",
    "not_offered",
    "pending",
  ]);
  expect(progress(input)).toEqual({ played: 0, planned: 2 });
});

describe("personne_banc", () => {
  it("chaque équipe retenue non forfait a au moins une victoire → won même avant la fin", () => {
    const input = buildInput(
      duel({
        slots: ["r1", "r2", "r3"],
        matches: [1, 2, 3].map((n) => ({ slot: `r${n}` as SlotKey, workshop: "w1", teams: ["A", "B"] })),
        results: [res("r1", "W", "L"), res("r2", "L", "W")],
      }),
    );
    expect(state(input, "personne_banc")).toBe("won");
  });

  it("une équipe sans victoire quand tout est joué → failed ; pending avant", () => {
    const spec = duel({ results: [res("r1", "W", "L")] });
    expect(state(buildInput(spec), "personne_banc")).toBe("pending");
    spec.results.push(res("r2", "D", "D"));
    expect(state(buildInput(spec), "personne_banc")).toBe("failed");
  });

  it("tournoi clos avec des rencontres sans résultat → failed, pas pending", () => {
    expect(state(buildInput(duel({ closed: true })), "personne_banc")).toBe("failed");
  });

  it("une équipe forfait n'a pas à gagner", () => {
    const input = buildInput(duel({ results: [res("r1", "W", "L")], status: { B: "forfeit" } }));
    expect(state(input, "personne_banc")).toBe("won");
  });
});

describe("zero_forfait", () => {
  it("pending tant que tout n'est pas joué ; won à la fin sans forfait", () => {
    const spec = duel({ results: [res("r1", "W", "L")] });
    expect(state(buildInput(spec), "zero_forfait")).toBe("pending");
    spec.results.push(res("r2", "L", "W"));
    expect(state(buildInput(spec), "zero_forfait")).toBe("won");
  });

  it("une équipe au statut forfait → failed immédiatement", () => {
    expect(state(buildInput(duel({ status: { B: "forfeit" } })), "zero_forfait")).toBe("failed");
  });

  it("une rencontre avec forfait → failed immédiatement", () => {
    const input = buildInput(duel({ results: [res("r1", "W", "L", ["B"])] }));
    expect(state(input, "zero_forfait")).toBe("failed");
  });

  it("une rencontre libre ne remplace pas une rencontre prévue", () => {
    const input = buildInput(duel({ results: [res("r1", "W", "L"), res("b1", "L", "W")] }));
    expect(state(input, "zero_forfait")).toBe("pending");
  });
});

describe("dans_les_temps", () => {
  const twoDays = (delays: number[], launched: SlotKey[] = ["r1", "r2"], closed = false) =>
    buildInput(
      duel({
        dayOf: { r2: 1 },
        launched,
        closed,
        delays: delays.map((seconds, dayIndex) => ({
          dayIndex,
          seconds,
          fromStart: `2027-06-0${5 + dayIndex}T00:00:00.000Z`,
        })),
      }),
    );

  it("retards 600 s et −300 s au dernier tour → won (l'avance compte 0)", () => {
    expect(state(twoDays([600, -300]), "dans_les_temps")).toBe("won");
    expect(state(twoDays([900, -300]), "dans_les_temps")).toBe("won");
  });

  it("600 + 400 → failed", () => {
    expect(state(twoDays([600, 400]), "dans_les_temps")).toBe("failed");
  });

  it("dernier tour du dernier jour pas lancé → pending ; clos → not_offered (jamais mesuré)", () => {
    expect(state(twoDays([600, 400], ["r1"]), "dans_les_temps")).toBe("pending");
    expect(state(twoDays([600, 400], ["r1"], true), "dans_les_temps")).toBe("not_offered");
    expect(state(twoDays([0, 0], [], true), "dans_les_temps")).toBe("not_offered");
    expect(state(twoDays([0, 0], ["r2"], true), "dans_les_temps")).toBe("not_offered");
  });

  it("retard relevé au lancement : un day_delays écrasé ensuite ne l'efface pas", () => {
    const input = buildInput(duel({ launched: ["r2"], launchDelays: [{ dayIndex: 0, round: 2, seconds: 1200 }] }));
    expect(state(input, "dans_les_temps")).toBe("failed");
  });

  it("relevés de 600 s et −300 s sur deux jours → won, quel que soit day_delays", () => {
    const input = twoDays([2000, 2000]);
    input.launchDelays = [
      { dayIndex: 0, round: 1, seconds: 600 },
      { dayIndex: 1, round: 2, seconds: -300 },
    ];
    expect(state(input, "dans_les_temps")).toBe("won");
  });

  it("sans relevé (launchDelays vide ou null) → retard du jour applicable à l'horaire prévu", () => {
    for (const launchDelays of [[], null]) {
      expect(state({ ...twoDays([600, 400]), launchDelays }, "dans_les_temps")).toBe("failed");
      expect(state({ ...twoDays([600, 300]), launchDelays }, "dans_les_temps")).toBe("won");
    }
  });

  it("un retard saisi après le début du dernier tour ne compte pas", () => {
    const input = buildInput(
      duel({
        launched: ["r2"],
        delays: [{ dayIndex: 0, seconds: 1200, fromStart: "2027-06-05T08:15:00.000Z" }],
      }),
    );
    expect(state(input, "dans_les_temps")).toBe("won");
  });

  it("sans état du direct → pending, not_offered une fois clos", () => {
    expect(state({ ...twoDays([0, 0]), live: null }, "dans_les_temps")).toBe("pending");
    expect(state({ ...twoDays([0, 0], [], true), live: null }, "dans_les_temps")).toBe("not_offered");
  });
});

describe("tous_presents", () => {
  const presence = (checks: boolean[]) => ({
    freeze: { teamIds: ["A", "B"] },
    checks: checks.map((ok, dayIndex) => ({ dayIndex, ok })),
  });

  it("pas de figement → not_offered", () => {
    const input = buildInput(duel({ presence: { freeze: null, checks: [{ dayIndex: 0, ok: true }] } }));
    expect(state(input, "tous_presents")).toBe("not_offered");
  });

  it("presence null (lecture en erreur) → not_offered", () => {
    expect(state(buildInput(duel({ closed: true })), "tous_presents")).toBe("not_offered");
  });

  it("figement {A,B}, contrôle du jour 0 ok, un seul jour → won", () => {
    expect(state(buildInput(duel({ presence: presence([true]) })), "tous_presents")).toBe("won");
  });

  it("contrôle ok=false → failed", () => {
    expect(state(buildInput(duel({ presence: presence([false]) })), "tous_presents")).toBe("failed");
  });

  it("équipe C ajoutée → failed ; B forfait → failed ; B retirée → failed", () => {
    const added = duel({ teams: [{ id: "A" }, { id: "B" }, { id: "C" }], presence: presence([true]) });
    expect(state(buildInput(added), "tous_presents")).toBe("failed");
    const forfeit = duel({ status: { B: "forfeit" }, presence: presence([true]) });
    expect(state(buildInput(forfeit), "tous_presents")).toBe("failed");
    const removed = buildInput(duel({ presence: presence([true]) }));
    delete removed.results.teamStatus.B;
    expect(state(removed, "tous_presents")).toBe("failed");
  });

  it("2 jours, seul le jour 0 contrôlé → pending ; failed une fois clos", () => {
    const spec = duel({ dayOf: { r2: 1 }, presence: presence([true]) });
    expect(state(buildInput(spec), "tous_presents")).toBe("pending");
    expect(state(buildInput({ ...spec, closed: true }), "tous_presents")).toBe("failed");
    expect(state(buildInput({ ...spec, presence: presence([true, true]) }), "tous_presents")).toBe("won");
  });
});

it("suspense : repris du calcul des classements", () => {
  expect(state(buildInput(duel({ closed: true })), "suspense")).toBe("failed");
});

describe("progress", () => {
  it("3 rencontres prévues dont 1 atelier fermé, 1 jouée → {played: 1, planned: 2}", () => {
    const input = buildInput(
      duel({
        matches: [
          { slot: "r1", workshop: "w1", teams: ["A", "B"] },
          { slot: "r2", workshop: "w1", teams: ["A", "B"] },
          { slot: "r2", workshop: "w2", teams: ["A", "B"] },
        ],
        closedWorkshops: ["w2"],
        results: [res("r1", "W", "L")],
      }),
    );
    expect(progress(input)).toEqual({ played: 1, planned: 2 });
  });

  it("forfaits comptés comme joués, rencontres libres ignorées", () => {
    const input = buildInput(duel({ results: [res("r1", "W", "L", ["B"]), res("b1", "W", "L")] }));
    expect(progress(input)).toEqual({ played: 1, planned: 2 });
  });
});

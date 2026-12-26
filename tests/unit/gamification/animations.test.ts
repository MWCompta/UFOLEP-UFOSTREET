import { describe, expect, it } from "vitest";
import {
  ANIMATION_GAP_MS,
  ANIMATION_MS,
  newEvents,
  pickAnimation,
  type ChallengeEvent,
} from "@/domain/gamification/animations";
import type { ChallengeState, CollectiveState, GamificationState } from "@/domain/gamification/types";

const state = (serie: ChallengeState, collective: CollectiveState = "pending"): GamificationState => ({
  teams: { A: [{ code: "serie", state: serie }] },
  collective: [{ code: "suspense", state: collective }],
  progress: { played: 0, planned: 0 },
});

type Code = "muraille" | "remontada" | "meilleure_attaque";
const team = (code: Code, teamId: string, workshopId?: string): ChallengeEvent => ({
  kind: "team",
  code,
  teamId,
  ...(workshopId ? { workshopId } : {}),
});
const serie: ChallengeEvent = { kind: "team", code: "serie", teamId: "A" };
const suspense: ChallengeEvent = { kind: "collective", code: "suspense" };

const NOW = 1_000_000;
const ready = { now: NOW, lastStartedAt: null, blocked: false };

it("durées : 3 min entre deux animations, 9 s à l'écran", () => {
  expect([ANIMATION_GAP_MS, ANIMATION_MS]).toEqual([180_000, 9_000]);
});

describe("newEvents", () => {
  it("prev null → aucun événement (chargement de l'écran)", () => {
    expect(newEvents(null, state("won", "won"))).toEqual([]);
  });

  it("pending → won annoncé ; won → won non ; won → pending non ; puis de nouveau annoncé", () => {
    const steps = [state("pending"), state("won"), state("won"), state("pending"), state("won")];
    const events = steps.slice(1).map((next, i) => newEvents(steps[i], next));
    expect(events).toEqual([[serie], [], [], [serie]]);
  });

  it("défi collectif réussi annoncé", () => {
    expect(newEvents(state("pending"), state("pending", "won"))).toEqual([suspense]);
  });

  it("défi inconnu à la lecture précédente (données arrivées après) non annoncé", () => {
    const next = state("won", "won");
    expect(newEvents({ ...state("won"), teams: {}, collective: [] }, next)).toEqual([]);
    expect(newEvents(state("won", "not_offered"), next)).toEqual([]);
  });

  it("Meilleure attaque : suivie atelier par atelier", () => {
    const attack = (w1: ChallengeState, w2: ChallengeState): GamificationState => ({
      ...state("pending"),
      teams: {
        A: [
          { code: "meilleure_attaque", workshopId: "w1", state: w1 },
          { code: "meilleure_attaque", workshopId: "w2", state: w2 },
        ],
      },
    });
    expect(newEvents(attack("won", "pending"), attack("won", "won"))).toEqual([team("meilleure_attaque", "A", "w2")]);
  });
});

describe("pickAnimation", () => {
  it("bloqué → null, file conservée", () => {
    expect(pickAnimation([serie], { ...ready, blocked: true })).toEqual({ show: null, queue: [serie] });
  });

  it("file vide → null", () => {
    expect(pickAnimation([], ready)).toEqual({ show: null, queue: [] });
  });

  it("2 min après la précédente → null ; 3 min → affiche et vide la file", () => {
    expect(pickAnimation([serie], { ...ready, lastStartedAt: NOW - 120_000 })).toEqual({ show: null, queue: [serie] });
    expect(pickAnimation([serie], { ...ready, lastStartedAt: NOW - 180_000 })).toEqual({
      show: [{ kind: "team", code: "serie", teamIds: ["A"] }],
      queue: [],
    });
  });

  it("regroupe 3 équipes Muraille en un groupe ; collectif avant remontada avant muraille", () => {
    const queue = [
      team("muraille", "A"),
      team("muraille", "B"),
      team("remontada", "D"),
      suspense,
      team("muraille", "C"),
      team("muraille", "A"),
    ];
    expect(pickAnimation(queue, ready).show).toEqual([
      { kind: "collective", code: "suspense", teamIds: [] },
      { kind: "team", code: "remontada", teamIds: ["D"] },
      { kind: "team", code: "muraille", teamIds: ["A", "B", "C"] },
    ]);
  });

  it("Meilleure attaque de 2 ateliers → 2 groupes distincts", () => {
    const queue = [team("meilleure_attaque", "A", "w1"), team("meilleure_attaque", "B", "w2")];
    expect(pickAnimation(queue, ready).show).toEqual([
      { kind: "team", code: "meilleure_attaque", workshopId: "w1", teamIds: ["A"] },
      { kind: "team", code: "meilleure_attaque", workshopId: "w2", teamIds: ["B"] },
    ]);
  });
});

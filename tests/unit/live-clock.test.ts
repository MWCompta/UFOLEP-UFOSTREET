import { describe, expect, it } from "vitest";
import { clockAt, nextSlot, slotDurations, type LiveState, type SlotRef } from "@/domain/live/clock";
import { snapshot } from "../fixtures/ranking-snapshot";

const T0 = "2027-03-08T09:00:00+01:00";
const at = (s: number) => new Date(Date.parse(T0) + s * 1000);
const state = (over: Partial<LiveState> = {}): LiveState => ({
  status: "running",
  slot: { dayIndex: 1, kind: "round", round: 1, breakIndex: null },
  startedAt: T0,
  pausedAt: null,
  pausedSeconds: 0,
  playSeconds: 900,
  slotSeconds: 1020,
  ...over,
});

describe("clockAt", () => {
  it("en cours : phase jeu, reste = jeu − écoulé", () => {
    expect(clockAt(state(), at(30))).toMatchObject({
      status: "running",
      phase: "play",
      remainingSeconds: 870,
      elapsedSeconds: 30,
    });
  });
  it("après le jeu : phase changement, reste jusqu'à la fin du créneau", () => {
    expect(clockAt(state(), at(950))).toMatchObject({ phase: "change", remainingSeconds: 70 });
  });
  it("pause : écoulé gelé quel que soit now", () => {
    const s = state({ status: "paused", pausedAt: at(60).toISOString() });
    expect(clockAt(s, at(60 + 300)).elapsedSeconds).toBe(60);
    expect(clockAt(s, at(60 + 300)).remainingSeconds).toBe(840);
  });
  it("retranche pausedSeconds", () => {
    expect(clockAt(state({ pausedSeconds: 120 }), at(200)).elapsedSeconds).toBe(80);
  });
  it("au-delà du créneau : over, reste 0", () => {
    expect(clockAt(state(), at(1020))).toMatchObject({ status: "over", remainingSeconds: 0 });
    expect(clockAt(state(), at(5000)).status).toBe("over");
  });
  it("playJustEnded : 10 s après la fin du jeu seulement", () => {
    expect(clockAt(state(), at(899)).playJustEnded).toBe(false);
    expect(clockAt(state(), at(903)).playJustEnded).toBe(true);
    expect(clockAt(state(), at(911)).playJustEnded).toBe(false);
  });
  it("phase unique quand jeu = créneau : pas de changement ni de playJustEnded", () => {
    const s = state({ playSeconds: 1020 });
    expect(clockAt(s, at(1010))).toMatchObject({ phase: "play", remainingSeconds: 10, playJustEnded: false });
  });
  it("idle : rien à compter", () => {
    expect(clockAt(state({ status: "idle", startedAt: null, slot: null }), at(10))).toMatchObject({
      status: "idle",
      phase: null,
      remainingSeconds: 0,
    });
  });
  it("un écart d'horloge négatif ne donne jamais un écoulé négatif", () => {
    expect(clockAt(state(), at(-20)).elapsedSeconds).toBe(0);
  });
  it("créneau « final » (périodes de phase finale) 480/480 : phase unique de jeu, puis over", () => {
    const s = state({
      slot: { dayIndex: 1, kind: "final", round: null, breakIndex: null },
      playSeconds: 480,
      slotSeconds: 480,
    });
    expect(clockAt(s, at(100))).toMatchObject({
      status: "running",
      phase: "play",
      remainingSeconds: 380,
      playJustEnded: false,
    });
    expect(clockAt(s, at(479))).toMatchObject({ phase: "play", remainingSeconds: 1, playJustEnded: false });
    expect(clockAt(s, at(480))).toMatchObject({ status: "over", phase: null, remainingSeconds: 0 });
  });
});

describe("slotDurations", () => {
  // Fixture : tours de 10 min, ateliers de 10 min ; rupture 20 min (atelier wr, 10 min).
  it("rotation : plus long atelier du tour, plafonné au créneau", () => {
    expect(slotDurations(snapshot, { dayIndex: 1, kind: "round", round: 1, breakIndex: null })).toEqual({
      playSeconds: 600,
      slotSeconds: 600,
    });
  });
  it("tour avec ateliers de 12 et 15 min dans un créneau de 17 min", () => {
    const s = structuredClone(snapshot);
    s.timeline[0].end = "2026-06-20T09:17:00+02:00";
    s.workshops.find((w) => w.id === "w1")!.durationMinutes = 12;
    s.workshops.find((w) => w.id === "w2")!.durationMinutes = 15;
    for (const id of ["w3", "w4"]) s.workshops.find((w) => w.id === id)!.durationMinutes = 1;
    expect(slotDurations(s, { dayIndex: 1, kind: "round", round: 1, breakIndex: null })).toEqual({
      playSeconds: 900,
      slotSeconds: 1020,
    });
    s.workshops.find((w) => w.id === "w2")!.durationMinutes = 20;
    expect(slotDurations(s, { dayIndex: 1, kind: "round", round: 1, breakIndex: null })).toEqual({
      playSeconds: 1020,
      slotSeconds: 1020,
    });
  });
  it("rupture à un seul atelier : sa durée", () => {
    expect(slotDurations(snapshot, { dayIndex: 1, kind: "break", round: null, breakIndex: 0 })).toEqual({
      playSeconds: 600,
      slotSeconds: 1200,
    });
  });
  it("pause repas sans atelier : tout le créneau", () => {
    const s = structuredClone(snapshot);
    const e = s.timeline.find((x) => x.breakIndex === 0)!;
    e.end = "2026-06-20T10:15:00+02:00";
    s.matches = s.matches.filter((m) => m.phase !== "rupture");
    expect(slotDurations(s, { dayIndex: 1, kind: "break", round: null, breakIndex: 0 })).toEqual({
      playSeconds: 2700,
      slotSeconds: 2700,
    });
  });
  it("créneau inconnu : erreur", () => {
    expect(() => slotDurations(snapshot, { dayIndex: 1, kind: "round", round: 99, breakIndex: null })).toThrow();
  });
});

describe("nextSlot", () => {
  const r = (round: number): SlotRef => ({ dayIndex: 1, kind: "round", round, breakIndex: null });
  it("rien lancé : premier créneau du jour", () => {
    expect(nextSlot(snapshot, 1, [])).toEqual(r(1));
    expect(nextSlot(snapshot, 2, [])).toEqual({ ...r(4), dayIndex: 2 });
  });
  it("après R1 : le suivant, bloc compris", () => {
    expect(nextSlot(snapshot, 1, [r(1)])).toEqual(r(2));
    expect(nextSlot(snapshot, 1, [r(1), r(2), r(3)])).toEqual({
      dayIndex: 1,
      kind: "break",
      round: null,
      breakIndex: 0,
    });
  });
  it("tout lancé : null", () => {
    expect(
      nextSlot(snapshot, 1, [r(1), r(2), r(3), { dayIndex: 1, kind: "break", round: null, breakIndex: 0 }]),
    ).toBeNull();
  });
});

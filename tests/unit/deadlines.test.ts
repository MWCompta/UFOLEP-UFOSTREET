import { describe, expect, it } from "vitest";
import { currentRound, editDeadline } from "@/domain/ranking/deadlines";
import { snapshot } from "../fixtures/ranking-snapshot";

// Jour 1 : T1 09:00-09:10, T2 09:10-09:20, T3 09:20-09:30, rupture 09:30-09:50.
// Jour 2 : T4 09:00-09:10, T5 09:10-09:20.

describe("editDeadline", () => {
  it("rotation : début du tour suivant du même jour", () => {
    expect(editDeadline(snapshot, { phase: "rotation", round: 2, breakIndex: null, dayIndex: 1 })).toBe(
      "2026-06-20T09:20:00+02:00",
    );
  });

  it("dernier tour du jour 1 : fin du tour + 15 min (pas le tour 4 du lendemain)", () => {
    expect(editDeadline(snapshot, { phase: "rotation", round: 3, breakIndex: null, dayIndex: 1 })).toBe(
      "2026-06-20T09:45:00+02:00",
    );
  });

  it("dernier tour du dernier jour : fin + 15 min", () => {
    expect(editDeadline(snapshot, { phase: "rotation", round: 5, breakIndex: null, dayIndex: 2 })).toBe(
      "2026-06-21T09:35:00+02:00",
    );
  });

  it("rupture : fin du bloc + 15 min", () => {
    expect(editDeadline(snapshot, { phase: "rupture", round: null, breakIndex: 0, dayIndex: 1 })).toBe(
      "2026-06-20T10:05:00+02:00",
    );
  });

  it("créneau inconnu : erreur", () => {
    expect(() => editDeadline(snapshot, { phase: "rotation", round: 9, breakIndex: null, dayIndex: 1 })).toThrow();
    expect(() => editDeadline(snapshot, { phase: "rupture", round: null, breakIndex: 5, dayIndex: 1 })).toThrow();
  });
});

describe("currentRound", () => {
  const at = (iso: string) => currentRound(snapshot, new Date(iso));

  it("avant le premier tour : premier tour", () => {
    expect(at("2026-06-20T07:00:00+02:00")).toEqual({ dayIndex: 1, round: 1 });
  });

  it("pendant un tour : ce tour ; à sa fin exacte : le suivant", () => {
    expect(at("2026-06-20T09:15:00+02:00")).toEqual({ dayIndex: 1, round: 2 });
    expect(at("2026-06-20T09:20:00+02:00")).toEqual({ dayIndex: 1, round: 3 });
  });

  it("pendant une pause (rupture, nuit) : tour suivant", () => {
    expect(at("2026-06-20T09:40:00+02:00")).toEqual({ dayIndex: 2, round: 4 });
    expect(at("2026-06-21T06:00:00+02:00")).toEqual({ dayIndex: 2, round: 4 });
  });

  it("après la fin : null", () => {
    expect(at("2026-06-21T09:20:00+02:00")).toBeNull();
    expect(at("2026-06-22T12:00:00+02:00")).toBeNull();
  });
});

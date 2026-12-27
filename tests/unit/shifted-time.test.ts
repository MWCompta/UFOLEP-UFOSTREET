import { describe, expect, it } from "vitest";
import type { DayDelay } from "@/domain/live/shift";
import { shiftedLabel, shiftedRangeLabel } from "@/lib/live/shifted-label";

const delay: DayDelay = { dayIndex: 0, seconds: 720, fromStart: "2027-03-08T09:30:00+01:00" };

describe("shiftedLabel", () => {
  it("affiche l'heure décalée et l'heure prévue après fromStart", () => {
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 0, [delay])).toEqual({ shown: "10:12", planned: "10:00" });
  });
  it("garde l'heure prévue avant fromStart", () => {
    expect(shiftedLabel("2027-03-08T09:00:00+01:00", 0, [delay])).toEqual({ shown: "09:00", planned: null });
  });
  it("sans retard (ou autre jour) : heure prévue seule", () => {
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 0, [])).toEqual({ shown: "10:00", planned: null });
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 1, [delay])).toEqual({ shown: "10:00", planned: null });
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 0, [{ ...delay, seconds: 0 }])).toEqual({
      shown: "10:00",
      planned: null,
    });
  });
  it("un retard négatif avance l'heure", () => {
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 0, [{ ...delay, seconds: -300 }])).toEqual({
      shown: "09:55",
      planned: "10:00",
    });
  });
  it("décale selon l'instant de référence du créneau, pas celui de l'étiquette", () => {
    // Créneau prévu à 09:30 (≥ fromStart) : sa fin 09:29 d'étiquette est décalée avec lui.
    expect(shiftedLabel("2027-03-08T09:29:00+01:00", 0, [delay], "2027-03-08T09:30:00+01:00")).toEqual({
      shown: "09:41",
      planned: "09:29",
    });
    // Créneau commencé avant fromStart : fin conservée même si elle est après.
    expect(shiftedLabel("2027-03-08T10:00:00+01:00", 0, [delay], "2027-03-08T09:00:00+01:00")).toEqual({
      shown: "10:00",
      planned: null,
    });
  });
  it("passe minuit en gardant le décalage horaire", () => {
    expect(
      shiftedLabel("2027-03-08T23:55:00+01:00", 0, [{ ...delay, fromStart: "2027-03-08T00:00:00+01:00" }]),
    ).toEqual({ shown: "00:07", planned: "23:55" });
  });
});

describe("shiftedRangeLabel", () => {
  it("décale début et fin selon le début prévu", () => {
    expect(shiftedRangeLabel("2027-03-08T10:00:00+01:00", "2027-03-08T10:45:00+01:00", 0, [delay])).toEqual({
      shown: "10:12-10:57",
      planned: "10:00-10:45",
    });
    expect(shiftedRangeLabel("2027-03-08T09:00:00+01:00", "2027-03-08T09:45:00+01:00", 0, [delay])).toEqual({
      shown: "09:00-09:45",
      planned: null,
    });
  });
  it("n'affiche que l'heure de début d'un bloc sans durée (11 Story en parallèle)", () => {
    expect(shiftedRangeLabel("2027-03-08T18:40:00+01:00", "2027-03-08T18:40:00+01:00", 0, [])).toEqual({
      shown: "18:40",
      planned: null,
    });
    expect(shiftedRangeLabel("2027-03-08T10:00:00+01:00", "2027-03-08T10:00:00+01:00", 0, [delay])).toEqual({
      shown: "10:12",
      planned: "10:00",
    });
  });
});

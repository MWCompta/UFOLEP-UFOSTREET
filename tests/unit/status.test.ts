import { describe, expect, it } from "vitest";
import { canTransition, manualStatusTargets, STATUS_LABELS, TOURNAMENT_STATUSES } from "@/domain/tournament/status";

describe("status", () => {
  it.each([
    ["draft", "registration_open"],
    ["registration_open", "registration_closed"],
    ["registration_closed", "registration_open"],
    ["draft", "in_progress"],
    ["registration_open", "in_progress"],
    ["registration_closed", "in_progress"],
    ["in_progress", "finished"],
    ["finished", "archived"],
  ] as const)("%s -> %s autorisé", (a, b) => {
    expect(canTransition(a, b)).toBe(true);
  });
  it.each([
    ["archived", "draft"],
    ["finished", "in_progress"],
    ["draft", "finished"],
    ["draft", "draft"],
  ] as const)("%s -> %s refusé", (a, b) => {
    expect(canTransition(a, b)).toBe(false);
  });
  it("a un libellé par statut", () => {
    for (const s of TOURNAMENT_STATUSES) expect(STATUS_LABELS[s]).toBeTruthy();
  });
});

describe("manualStatusTargets (choix de statut de l'onglet Infos)", () => {
  it("transitions permises, sauf « Terminé » en cours et « Archivé » (boutons avec confirmation)", () => {
    expect(manualStatusTargets("draft")).toEqual(["registration_open", "in_progress"]);
    expect(manualStatusTargets("registration_closed")).toEqual(["registration_open", "in_progress"]);
    expect(manualStatusTargets("in_progress")).toEqual([]);
    expect(manualStatusTargets("finished")).toEqual([]);
    expect(manualStatusTargets("archived")).toEqual([]);
  });
});

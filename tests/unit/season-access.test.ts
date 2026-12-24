import { describe, expect, it } from "vitest";
import type { AppRole, SessionUser } from "@/lib/auth/session-model";
import { canOpenStats, readErrorMessage, SCOPE_FORBIDDEN, statsCommitteeIds } from "@/lib/season/access";

const user = (...roles: [AppRole, string | null][]): SessionUser => ({
  id: "u",
  email: "u@test.local",
  firstName: null,
  lastName: null,
  roles: roles.map(([role, committeeId]) => ({ role, committeeId, tournamentId: null })),
});

describe("statsCommitteeIds", () => {
  it("architecte : tous les tournois", () => {
    expect(statsCommitteeIds(user(["architect", null]))).toBeNull();
  });
  it("chargé·e de tournoi : ses comités, sans doublon", () => {
    expect(statsCommitteeIds(user(["tournament_manager", "c54"], ["tournament_manager", "c54"]))).toEqual(["c54"]);
  });
  it("responsable de comité seul : aucun lien (can_manage_tournament refuse)", () => {
    expect(statsCommitteeIds(user(["committee_manager", "c54"]))).toEqual([]);
  });
  it("responsable d'un comité et chargé·e d'un autre : seulement ce dernier", () => {
    expect(statsCommitteeIds(user(["committee_manager", "c54"], ["tournament_manager", "c57"]))).toEqual(["c57"]);
  });
});

describe("canOpenStats", () => {
  it("null : tout tournoi ; liste : seulement ses tournois", () => {
    expect(canOpenStats(null, "t1")).toBe(true);
    expect(canOpenStats(["t1"], "t1")).toBe(true);
    expect(canOpenStats(["t1"], "t2")).toBe(false);
    expect(canOpenStats([], "t1")).toBe(false);
  });
});

describe("readErrorMessage", () => {
  it("lecture refusée : message de périmètre", () => {
    expect(readErrorMessage({ code: "P0001", message: "FORBIDDEN" }, "repli")).toBe(
      "Accès non autorisé à ce périmètre.",
    );
    expect(SCOPE_FORBIDDEN).toBe("Accès non autorisé à ce périmètre.");
  });
  it("autre erreur : message de repli", () => {
    expect(readErrorMessage({ code: "08006", message: "connexion" }, "repli")).toBe("repli");
  });
});

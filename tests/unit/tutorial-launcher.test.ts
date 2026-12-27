import { describe, expect, it } from "vitest";
import type { AppRole, SessionUser } from "@/lib/auth/session-model";
import { shouldAutoStart } from "@/lib/tutorial/launch";
import type { TourId } from "@/lib/tutorial/types";

const userWith = (...roles: AppRole[]): SessionUser => ({
  id: "u1",
  email: "u1@test.local",
  firstName: null,
  lastName: null,
  roles: roles.map((role) => ({ role, committeeId: role === "architect" ? null : "c54", tournamentId: null })),
});

const charge = userWith("tournament_manager");
const none = new Set<TourId>();

describe("shouldAutoStart", () => {
  it("vrai : chargée sans parcours vu", () => {
    expect(shouldAutoStart({ tour: "decouverte", seen: none, user: charge, optOut: false })).toBe(true);
    expect(shouldAutoStart({ tour: "premier_tournoi", seen: none, user: charge, optOut: false })).toBe(true);
  });

  it("faux : cookie d'opt-out", () => {
    expect(shouldAutoStart({ tour: "decouverte", seen: none, user: charge, optOut: true })).toBe(false);
  });

  it("faux : lecture des parcours vus en échec", () => {
    expect(shouldAutoStart({ tour: "decouverte", seen: null, user: charge, optOut: false })).toBe(false);
  });

  it("faux : personne non connectée", () => {
    expect(shouldAutoStart({ tour: "decouverte", seen: none, user: null, optOut: false })).toBe(false);
  });

  it("faux : sans rôle, ou staff seulement", () => {
    expect(shouldAutoStart({ tour: "decouverte", seen: none, user: userWith(), optOut: false })).toBe(false);
    expect(shouldAutoStart({ tour: "decouverte", seen: none, user: userWith("staff"), optOut: false })).toBe(false);
  });

  it("faux : parcours déjà vu", () => {
    const seen = new Set<TourId>(["decouverte"]);
    expect(shouldAutoStart({ tour: "decouverte", seen, user: charge, optOut: false })).toBe(false);
    expect(shouldAutoStart({ tour: "premier_tournoi", seen, user: charge, optOut: false })).toBe(true);
  });

  it("administration : architecte seulement", () => {
    expect(shouldAutoStart({ tour: "administration", seen: none, user: charge, optOut: false })).toBe(false);
    expect(shouldAutoStart({ tour: "administration", seen: none, user: userWith("committee_manager"), optOut: false })).toBe(
      false,
    );
    expect(shouldAutoStart({ tour: "administration", seen: none, user: userWith("architect"), optOut: false })).toBe(true);
  });
});

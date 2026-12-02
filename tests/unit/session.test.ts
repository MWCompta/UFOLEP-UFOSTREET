import { describe, expect, it } from "vitest";
import { homePathFor, toSessionUser } from "@/lib/auth/session-model";

const profile = { id: "u1", email: "a@b.fr", first_name: "Ada", last_name: null };
const base = { id: "u1", email: "a@b.fr", firstName: "Ada", lastName: null };

describe("homePathFor", () => {
  it("envoie l'architecte vers /admin/demandes", () => {
    const user = { ...base, roles: [{ role: "architect" as const, committeeId: null, tournamentId: null }] };
    expect(homePathFor(user)).toBe("/admin/demandes");
  });
  it("envoie un chargé de tournoi vers /espace", () => {
    const user = { ...base, roles: [{ role: "tournament_manager" as const, committeeId: "c1", tournamentId: null }] };
    expect(homePathFor(user)).toBe("/espace");
  });
  it("envoie un utilisateur sans rôle vers /espace", () => {
    expect(homePathFor({ ...base, roles: [] })).toBe("/espace");
  });
});

describe("toSessionUser", () => {
  it("mappe le profil et les rôles", () => {
    const user = toSessionUser(profile, [
      { role: "tournament_manager", committee_id: "c1", tournament_id: null },
    ]);
    expect(user).toEqual({
      id: "u1",
      email: "a@b.fr",
      firstName: "Ada",
      lastName: null,
      roles: [{ role: "tournament_manager", committeeId: "c1", tournamentId: null }],
    });
  });
  it("tolère un e-mail absent", () => {
    expect(toSessionUser({ ...profile, email: null }, []).email).toBe("");
  });
});

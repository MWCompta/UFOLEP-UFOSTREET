import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppRole, SessionUser } from "@/lib/auth/session-model";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
let reply: Reply;
let user: SessionUser | null;
const upsert = vi.fn(async () => reply);
const select = vi.fn(async () => reply);
const from = vi.fn(() => ({ upsert, select }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: async () => user }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ from }) }));

const { markTourSeen } = await import("@/lib/tutorial/actions");
const { seenTours } = await import("@/lib/tutorial/seen");

const id = "00000000-0000-4000-8000-000000000001";
const withRole = (...roles: AppRole[]): SessionUser => ({
  id,
  email: "a@test.local",
  firstName: null,
  lastName: null,
  roles: roles.map((role) => ({ role, committeeId: null, tournamentId: null })),
});

beforeEach(() => {
  vi.clearAllMocks();
  reply = { data: null, error: null };
  user = withRole("tournament_manager");
});

describe("markTourSeen", () => {
  const refused = async (tour: string) => {
    expect(await markTourSeen(tour)).toEqual({ ok: false });
    expect(upsert).not.toHaveBeenCalled();
  };

  it("parcours inconnu : refusé sans écriture", async () => {
    await refused("autre");
  });

  it("sans personne connectée : refusé sans écriture", async () => {
    user = null;
    await refused("decouverte");
  });

  it("sans rôle de gestion (aucun rôle ou staff seul) : refusé sans écriture", async () => {
    user = withRole();
    await refused("decouverte");
    user = withRole("staff");
    await refused("premier_tournoi");
  });

  it("parcours « administration » réservé à l'architecte", async () => {
    user = withRole("committee_manager");
    await refused("administration");
    user = withRole("architect");
    expect(await markTourSeen("administration")).toEqual({ ok: true });
  });

  it("enregistre le parcours du compte connecté, sans erreur s'il est déjà vu", async () => {
    expect(await markTourSeen("premier_tournoi")).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("tutorial_views");
    expect(upsert).toHaveBeenCalledWith(
      { user_id: id, tour: "premier_tournoi" },
      { onConflict: "user_id,tour", ignoreDuplicates: true },
    );
  });

  it("erreur de la base : { ok: false }", async () => {
    reply = { data: null, error: { code: "42501" } };
    expect(await markTourSeen("decouverte")).toEqual({ ok: false });
  });

  it("exception (réseau) : { ok: false }, rien ne remonte au navigateur", async () => {
    upsert.mockRejectedValueOnce(new Error("fetch failed"));
    expect(await markTourSeen("decouverte")).toEqual({ ok: false });
  });
});

describe("seenTours", () => {
  it("rend les parcours déjà vus", async () => {
    reply = { data: [{ tour: "decouverte" }, { tour: "premier_tournoi" }], error: null };
    expect(await seenTours()).toEqual(new Set(["decouverte", "premier_tournoi"]));
  });

  it("erreur de lecture : null (rien ne sera lancé)", async () => {
    reply = { data: null, error: { code: "42501" } };
    expect(await seenTours()).toBeNull();
    select.mockRejectedValueOnce(new Error("fetch failed"));
    expect(await seenTours()).toBeNull();
  });
});

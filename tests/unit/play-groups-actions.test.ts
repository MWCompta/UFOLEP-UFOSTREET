import { beforeEach, describe, expect, it, vi } from "vitest";

// savePlayGroups (page Catégories) : appelle set_play_groups avec p_clear_schedule et
// traduit les codes d'erreur de la base.

const supabase = { rpc: vi.fn() };
const getSessionUser = vi.fn();
const requireTournamentManager = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));
vi.mock("@/lib/auth/session", () => ({ getSessionUser }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager }));

const { savePlayGroups } = await import("@/app/(tournoi)/espace/tournois/[id]/categories/actions");

const T = "00000000-0000-4000-8000-000000000001";
const MIXTE = "00000000-0000-4000-8000-000000000011";
const FEMININE = "00000000-0000-4000-8000-000000000012";
const U15 = "00000000-0000-4000-8000-000000000013";
const GROUPS = [
  { id: "nouveau:x", categoryIds: [MIXTE, FEMININE], finalsMerged: true },
  { id: U15, categoryIds: [U15], finalsMerged: false },
];

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUser.mockResolvedValue({ id: "u1" });
  requireTournamentManager.mockResolvedValue({ tournament: { id: T } });
  supabase.rpc.mockResolvedValue({ data: null, error: null });
});

describe("savePlayGroups", () => {
  it("passe la composition (sans identifiants) et p_clear_schedule à set_play_groups", async () => {
    expect(await savePlayGroups(T, GROUPS, true)).toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenCalledWith("set_play_groups", {
      p_tournament_id: T,
      p_groups: [
        { categoryIds: [MIXTE, FEMININE], finalsMerged: true },
        { categoryIds: [U15], finalsMerged: false },
      ],
      p_clear_schedule: true,
    });
  });

  it("planning enregistré sans confirmation : PLAY_GROUPS_SCHEDULE_EXISTS traduit", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "PLAY_GROUPS_SCHEDULE_EXISTS" } });
    expect(await savePlayGroups(T, GROUPS, false)).toEqual({
      ok: false,
      code: "PLAY_GROUPS_SCHEDULE_EXISTS",
      message: "Un planning est enregistré : confirmez sa suppression pour changer les groupes.",
    });
    expect(supabase.rpc.mock.calls[0][1]).toMatchObject({ p_clear_schedule: false });
  });

  it("charge utile mal formée : PLAY_GROUPS_INVALID sans appel à la base", async () => {
    const r = await savePlayGroups(T, [{ id: "x", categoryIds: ["pas-un-uuid"], finalsMerged: false }], false);
    expect(r).toMatchObject({ ok: false, code: "PLAY_GROUPS_INVALID" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("session expirée : SESSION_EXPIRED, sans redirection ni appel à la base", async () => {
    getSessionUser.mockResolvedValue(null);
    expect(await savePlayGroups(T, GROUPS, false)).toMatchObject({ ok: false, code: "SESSION_EXPIRED" });
    expect(requireTournamentManager).not.toHaveBeenCalled();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

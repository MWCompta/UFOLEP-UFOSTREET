import { beforeEach, describe, expect, it, vi } from "vitest";

const supabase = { rpc: vi.fn() };
const getSessionUser = vi.fn();
const requireTournamentManager = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));
vi.mock("@/lib/auth/session", () => ({ getSessionUser }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager }));

const { publishSchedule, saveSchedule, unpublishSchedule } = await import("@/app/(tournoi)/espace/tournois/[id]/planning/actions");

const ID = "00000000-0000-4000-8000-000000000001";
const EXPIRED = "Votre session a expiré : reconnectez-vous dans un autre onglet puis réessayez.";

describe("actions du planning, session expirée", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue(null);
    // Comportement réel sans session : redirection (exception NEXT_REDIRECT).
    requireTournamentManager.mockRejectedValue(new Error("NEXT_REDIRECT"));
  });

  it("enregistrer, publier, dépublier : SESSION_EXPIRED avec un message, sans redirection ni appel à la base", async () => {
    const draft = { settings: {}, roundMinutes: 12, days: [], breaks: [], matches: [] } as never;
    for (const result of [
      await saveSchedule(ID, 1, draft),
      await publishSchedule(ID, 1, {}),
      await unpublishSchedule(ID),
    ]) {
      expect(result).toEqual({ ok: false, code: "SESSION_EXPIRED", message: EXPIRED });
    }
    expect(requireTournamentManager).not.toHaveBeenCalled();
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

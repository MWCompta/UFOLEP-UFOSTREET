import { describe, expect, it, vi } from "vitest";

const supabase = { rpc: vi.fn() };
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager: vi.fn(async () => ({})) }));

import { revealStaffLink } from "@/app/(tournoi)/espace/tournois/[id]/staff/actions";
import { tournamentErrorMessage } from "@/lib/tournaments/errors";

describe("revealStaffLink", () => {
  it("identifiant d'accès mal formé → FORBIDDEN, sans appel à la base", async () => {
    const r = await revealStaffLink("00000000-0000-4000-8000-000000000001", "pas-un-uuid");
    expect(r).toEqual({ error: tournamentErrorMessage("FORBIDDEN") });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

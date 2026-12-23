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

const { saveScheduleRest } = await import("@/app/espace/tournois/[id]/planning/actions");

const ID = "00000000-0000-4000-8000-000000000001";
const CAT = "00000000-0000-4000-8000-0000000000c1";
const WS = "00000000-0000-4000-8000-0000000000a1";
const T1 = "00000000-0000-4000-8000-0000000000e1";
const T2 = "00000000-0000-4000-8000-0000000000e2";

const draft = {
  settings: { scenario: "single_day", oddTeamMode: "bye", seed: 7 },
  roundMinutes: 12,
  days: [{ dayIndex: 1, date: "2027-04-10", startTime: "09:00", targetEndTime: null, roundCount: 6, categoryIds: null }],
  breaks: [],
  matches: [
    {
      phase: "rotation",
      round: 5,
      workshopId: WS,
      groupId: CAT,
      teams: [
        { teamId: T1, position: 1 },
        { teamId: T2, position: 2 },
      ],
    },
  ],
} as const;

const snapshot = { generatedAt: "2027-04-10T10:00:00.000Z", teams: [{ teamId: T1, fromRound: 5 }] } as never;

describe("saveScheduleRest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionUser.mockResolvedValue({ id: "u1" });
    requireTournamentManager.mockResolvedValue({ tournament: { id: ID } });
  });

  it("transmet le premier tour recalculé et l'instantané à save_schedule_rest", async () => {
    supabase.rpc.mockResolvedValue({ data: 9, error: null });
    const result = await saveScheduleRest(ID, 8, 5, draft as never, snapshot);
    expect(result).toEqual({ ok: true, revision: 9 });
    expect(supabase.rpc).toHaveBeenCalledWith("save_schedule_rest", {
      p_tournament_id: ID,
      p_expected_revision: 8,
      p_from_round: 5,
      // save_schedule_rest (20261224001300) lit encore categoryId : même identifiant que le groupe.
      p_schedule: { ...draft, matches: [{ ...draft.matches[0], categoryId: CAT }] },
      p_snapshot: snapshot,
    });
  });

  it("avant le tournoi : instantané nul", async () => {
    supabase.rpc.mockResolvedValue({ data: 2, error: null });
    await saveScheduleRest(ID, 1, 1, draft as never, null);
    expect(supabase.rpc.mock.calls[0][1]).toMatchObject({ p_from_round: 1, p_snapshot: null });
  });

  it("traduit SCHEDULE_ROUND_STARTED avec le texte exact", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "SCHEDULE_ROUND_STARTED" } });
    expect(await saveScheduleRest(ID, 8, 5, draft as never, snapshot)).toEqual({
      ok: false,
      code: "SCHEDULE_ROUND_STARTED",
      message: "Un tour a commencé pendant le calcul : relancez le recalcul.",
    });
  });

  it("refuse un premier tour < 1 (ou non entier) sans appeler la base", async () => {
    for (const fromRound of [0, -1, 1.5, Number.NaN]) {
      const result = await saveScheduleRest(ID, 8, fromRound, draft as never, null);
      expect(result).toMatchObject({ ok: false, code: "SCHEDULE_INVALID" });
    }
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("session expirée : échec lisible, sans appel à la base", async () => {
    getSessionUser.mockResolvedValue(null);
    expect(await saveScheduleRest(ID, 8, 5, draft as never, snapshot)).toMatchObject({
      ok: false,
      code: "SESSION_EXPIRED",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });
});

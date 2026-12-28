import { beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
const handlers: Record<string, (args: Record<string, unknown>) => Reply> = {};
const tables: Record<string, Reply> = {};

const supabase = {
  rpc: vi.fn(async (name: string, args: Record<string, unknown>): Promise<Reply> => {
    const h = handlers[name];
    if (!h) throw new Error(`RPC inattendue : ${name}`);
    return h(args);
  }),
  from: vi.fn((table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => tables[table] ?? { data: null, error: null },
      then: (resolve: (r: Reply) => unknown) => resolve(tables[table] ?? { data: [], error: null }),
    };
    return chain;
  }),
};

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { createFreeMatch, saveStoryResult, setTieDraw } = await import("@/app/(tournoi)/staff/table/actions");

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const T = id(1);
const TEAM = id(2);
const CAT = id(3);
const BRK = id(4);
const WS = id(5);
const MATCH = id(6);
const p0001 = (message: string) => ({ data: null, error: { code: "P0001", message } });
const calls = (name: string) => supabase.rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  for (const k of Object.keys(handlers)) delete handlers[k];
  for (const k of Object.keys(tables)) delete tables[k];
});

describe("saveStoryResult", () => {
  beforeEach(() => {
    handlers.save_story_result = () => ({ data: null, error: null });
    tables.tournaments = { data: { settings: { storyChallenge: true } }, error: null };
  });

  it("défi 11 Story désactivé → STORY_DISABLED sans appel ; tournoi illisible → FORBIDDEN", async () => {
    tables.tournaments = { data: { settings: { storyChallenge: false } }, error: null };
    const off = await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: true });
    expect(off).toMatchObject({ ok: false, code: "STORY_DISABLED" });
    expect((off as { message: string }).message).toContain("11 Story");
    tables.tournaments = { data: null, error: null };
    expect(await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: true })).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("points du barème de l'atelier 11 Story, quoi que le navigateur envoie", async () => {
    tables.workshops = {
      data: [
        { id: id(10), label: "Foot", rule: { type: "versus", win: 4, draw: 2, loss: 1 } },
        { id: id(11), label: "11 Story Insta", rule: { type: "contract", fulfilled: 8, failed: 2 } },
      ],
      error: null,
    };
    const forged = { tournamentId: T, teamId: TEAM, fulfilled: true, points: 1000 } as never;
    expect(await saveStoryResult(forged)).toEqual({ ok: true });
    expect(await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: false })).toEqual({ ok: true });
    expect(calls("save_story_result")).toEqual([
      { p_tournament_id: T, p_team_id: TEAM, p_fulfilled: true, p_points: 8 },
      { p_tournament_id: T, p_team_id: TEAM, p_fulfilled: false, p_points: 2 },
    ]);
  });

  it("sans atelier 11 Story : barème contract par défaut (6 / 0)", async () => {
    tables.workshops = { data: [{ id: id(10), label: "Foot", rule: { type: "versus" } }], error: null };
    await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: true });
    expect(calls("save_story_result")[0].p_points).toBe(6);
  });

  it("saisie invalide → RESULT_INVALID sans appel ; refus de la base traduit", async () => {
    const r = await saveStoryResult({ tournamentId: "x", teamId: TEAM, fulfilled: true });
    expect(r).toMatchObject({ ok: false, code: "RESULT_INVALID" });
    expect(await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: "oui" } as never)).toMatchObject({
      code: "RESULT_INVALID",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
    handlers.save_story_result = () => p0001("RESULTS_CLOSED");
    const closed = await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: true });
    expect(closed).toMatchObject({ ok: false, code: "RESULTS_CLOSED" });
    expect((closed as { message: string }).message).not.toBe("");
    handlers.save_story_result = () => p0001("FORBIDDEN");
    expect(await saveStoryResult({ tournamentId: T, teamId: TEAM, fulfilled: true })).toMatchObject({
      code: "FORBIDDEN",
    });
  });
});

describe("createFreeMatch", () => {
  const input = (teamIds: string[]) => ({ tournamentId: T, breakId: BRK, workshopId: WS, teamIds });

  it("crée la rencontre et renvoie son identifiant", async () => {
    handlers.create_free_match = () => ({ data: MATCH, error: null });
    expect(await createFreeMatch(input([id(20), id(21)]))).toEqual({ ok: true, matchId: MATCH });
    expect(calls("create_free_match")[0]).toEqual({
      p_tournament_id: T,
      p_break_id: BRK,
      p_workshop_id: WS,
      p_team_ids: [id(20), id(21)],
      p_request_id: null,
    });
  });

  it("transmet l'identifiant de demande (rejeu sans doublon) ; identifiant invalide → sans appel", async () => {
    handlers.create_free_match = () => ({ data: MATCH, error: null });
    expect(await createFreeMatch({ ...input([id(20)]), requestId: id(30) })).toEqual({ ok: true, matchId: MATCH });
    expect(calls("create_free_match")[0]).toMatchObject({ p_request_id: id(30) });
    expect(await createFreeMatch({ ...input([id(20)]), requestId: "x" })).toMatchObject({ code: "FREE_MATCH_INVALID" });
    expect(supabase.rpc).toHaveBeenCalledTimes(1);
  });

  it("aucune équipe, plus de 64 équipes ou identifiant invalide → FREE_MATCH_INVALID sans appel", async () => {
    expect(await createFreeMatch(input([]))).toMatchObject({ ok: false, code: "FREE_MATCH_INVALID" });
    const many = Array.from({ length: 65 }, (_, i) => id(100 + i));
    expect(await createFreeMatch(input(many))).toMatchObject({ code: "FREE_MATCH_INVALID" });
    expect(await createFreeMatch(input(["pas-un-uuid"]))).toMatchObject({ code: "FREE_MATCH_INVALID" });
    expect(await createFreeMatch({ ...input([id(20)]), breakId: "x" })).toMatchObject({ code: "FREE_MATCH_INVALID" });
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("refus de la base traduits ; identifiant renvoyé illisible → erreur", async () => {
    handlers.create_free_match = () => p0001("FREE_MATCH_INVALID");
    expect(await createFreeMatch(input([id(20)]))).toMatchObject({ ok: false, code: "FREE_MATCH_INVALID" });
    handlers.create_free_match = () => p0001("FORBIDDEN");
    expect(await createFreeMatch(input([id(20)]))).toMatchObject({ ok: false, code: "FORBIDDEN" });
    handlers.create_free_match = () => ({ data: "pas-un-uuid", error: null });
    expect(await createFreeMatch(input([id(20)]))).toMatchObject({ ok: false });
  });
});

describe("setTieDraw", () => {
  beforeEach(() => {
    handlers.set_tie_draw = () => ({ data: null, error: null });
  });

  it("enregistre l'ordre ; liste vide : tirage effacé", async () => {
    expect(await setTieDraw({ tournamentId: T, categoryId: CAT, teamIds: [id(21), id(20)] })).toEqual({ ok: true });
    expect(await setTieDraw({ tournamentId: T, categoryId: CAT, teamIds: [] })).toEqual({ ok: true });
    expect(calls("set_tie_draw")).toEqual([
      { p_tournament_id: T, p_category_id: CAT, p_team_ids: [id(21), id(20)] },
      { p_tournament_id: T, p_category_id: CAT, p_team_ids: [] },
    ]);
  });

  it("plus de 200 équipes refusé sans appel ; refus de la base traduit", async () => {
    const many = Array.from({ length: 201 }, (_, i) => id(1000 + i));
    expect(await setTieDraw({ tournamentId: T, categoryId: CAT, teamIds: many })).toMatchObject({
      ok: false,
      code: "INVALID_TEAM",
    });
    expect(supabase.rpc).not.toHaveBeenCalled();
    handlers.set_tie_draw = () => p0001("CATEGORY_NOT_FOUND");
    expect(await setTieDraw({ tournamentId: T, categoryId: CAT, teamIds: [id(20)] })).toMatchObject({
      code: "CATEGORY_NOT_FOUND",
    });
  });
});

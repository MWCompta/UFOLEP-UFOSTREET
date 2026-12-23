import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn(),
}));

const snapshot = {
  days: [{ dayIndex: 1, date: "2026-06-20", categoryIds: null }],
  timeline: [],
  matches: [],
  workshops: [],
  teams: [],
  categories: [{ id: "A", label: "11-14 ans", groupId: "A" }],
  rounds: [],
  breaks: [],
};
vi.mock("@/lib/schedule/public-load", () => ({
  loadPublicSchedule: async () => ({ tournament: {}, schedule: { version: 1, publishedAt: "x", snapshot } }),
}));

type Res = { data: unknown; error: { message: string } | null };
let rpc: Record<string, Res>;
const row = {
  id: "id",
  committee_id: "c",
  program_id: "p",
  season_id: "s",
  slug: "t",
  name: "Tournoi",
  event_type: "tournament",
  starts_on: "2026-06-20",
  ends_on: "2026-06-20",
  location: "Lunéville",
  description: "",
  status: "finished",
  settings: {},
  finals: {},
};
const query = { select: () => query, eq: () => query, neq: () => query, maybeSingle: async () => ({ data: row, error: null }) };
const supabase = { rpc: vi.fn(async (name: string) => rpc[name]), from: () => query };
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { loadClosure } = await import("@/lib/closure/load");

const results = {
  results: [],
  story: [],
  teamStatus: {},
  forfeitSince: {},
  draws: {},
  forfeits: [],
  classicWorkshopIds: [],
  tieBreakers: ["points"],
  bonus: {},
};
const finals = { seeding: "ranking", versus: { win: 3, draw: 1, loss: 0 }, groups: [], categories: [] };
const live = {
  tournamentId: "id",
  serverNow: "2026-06-20T12:00:00Z",
  state: {
    status: "over",
    slot: null,
    finalSlots: [],
    startedAt: null,
    pausedAt: null,
    pausedSeconds: 0,
    playSeconds: 0,
    slotSeconds: 0,
  },
  launched: [],
  delays: [],
  closedWorkshopIds: [],
  screen: { mode: "rotation", announcement: null },
};
const ok = (data: unknown): Res => ({ data, error: null });
const failed: Res = { data: null, error: { message: "boom" } };

describe("loadClosure", () => {
  beforeEach(() => {
    rpc = { public_results: ok(results), public_finals: ok(finals), public_live: ok(live) };
  });

  it("lectures valides : résultats calculés", async () => {
    const r = await loadClosure("ok");
    expect(r.tournament).toMatchObject({ slug: "t", status: "finished" });
    expect(r.closure?.units.map((u) => u.id)).toEqual(["A"]);
  });

  it("phase finale non publiée (null) : calcul sans tableau", async () => {
    rpc.public_finals = ok(null);
    expect((await loadClosure("finals-null")).closure).not.toBeNull();
  });

  it.each([
    ["public_finals en erreur", "public_finals", failed],
    ["public_finals illisible", "public_finals", ok({ seeding: 3 })],
    ["public_live en erreur", "public_live", failed],
    ["public_live illisible", "public_live", ok({ state: null })],
  ])("%s : aucun résultat partiel (closure null), cause journalisée", async (label, name, res) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc[name] = res;
    expect((await loadClosure(label)).closure).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining(name), expect.anything());
    log.mockRestore();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound }));

let tournamentRow: { name: string; slug: string } | null;
let rpcResults: Record<string, unknown>;
const getPublicUrl = vi.fn((path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }));
const supabase = {
  from: () => ({
    select: () => ({
      eq: () => ({ neq: () => ({ maybeSingle: async () => ({ data: tournamentRow, error: null }) }) }),
    }),
  }),
  rpc: vi.fn(async (name: string) => ({ data: rpcResults[name] ?? null, error: null })),
  storage: { from: () => ({ getPublicUrl }) },
};
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { loadPublicSchedule } = await import("@/lib/schedule/public-load");

const snapshot = {
  days: [],
  timeline: [],
  matches: [],
  workshops: [],
  teams: [],
  categories: [],
  breaks: [],
};

describe("loadPublicSchedule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tournamentRow = { name: "Tournoi", slug: "t" };
    rpcResults = {};
  });

  it("tournoi absent ou brouillon : 404", async () => {
    tournamentRow = null;
    await expect(loadPublicSchedule("x")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("RPC null : schedule null", async () => {
    const r = await loadPublicSchedule("t");
    expect(r.schedule).toBeNull();
    expect(r.plan).toEqual({ imageUrl: null, markers: [] });
  });

  it("forme invalide : schedule null, journalisée, sans erreur", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcResults.public_schedule = { version: "x", publishedAt: 1, snapshot: {} };
    const r = await loadPublicSchedule("t");
    expect(r.schedule).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it("planning valide et URL d'image via getPublicUrl", async () => {
    rpcResults.public_schedule = { version: 2, publishedAt: "2026-12-01T10:00:00Z", snapshot };
    rpcResults.public_site_plan = {
      imagePath: "abc/plan.png",
      markers: [{ workshopId: "w1", label: "Foot", x: 0.1, y: 0.2 }],
    };
    const r = await loadPublicSchedule("t");
    expect(r.schedule?.version).toBe(2);
    expect(getPublicUrl).toHaveBeenCalledWith("abc/plan.png");
    expect(r.plan.imageUrl).toBe("https://files.test/abc/plan.png");
    expect(r.plan.markers).toHaveLength(1);
  });

  it("plan sans image : imageUrl null", async () => {
    rpcResults.public_site_plan = { imagePath: null, markers: [] };
    expect((await loadPublicSchedule("t")).plan.imageUrl).toBeNull();
    expect(getPublicUrl).not.toHaveBeenCalled();
  });
});

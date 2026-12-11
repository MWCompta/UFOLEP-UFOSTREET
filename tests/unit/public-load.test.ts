import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound }));

let rpcResults: Record<string, unknown>;
const getPublicUrl = vi.fn((path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }));
const supabase = {
  rpc: vi.fn(async (name: string) => ({ data: rpcResults[name] ?? null, error: null })),
  storage: { from: () => ({ getPublicUrl }) },
};
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { loadPublicSchedule, loadPublicStandingsSnapshot } = await import("@/lib/schedule/public-load");

/** Lieu et dates fournis par public_site_plan (en-tête des PDF de page). */
const HEAD = { location: "Gymnase de Lunéville", startsOn: "2026-12-19", endsOn: "2026-12-20" };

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
    rpcResults = { public_site_plan: { ...HEAD, name: "Tournoi", imagePath: null, markers: [] } };
  });

  it("tournoi absent ou brouillon : 404", async () => {
    rpcResults = {};
    await expect(loadPublicSchedule("x")).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("plan de forme invalide : 404, jamais 500", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcResults.public_site_plan = { imagePath: 3 };
    await expect(loadPublicSchedule("t")).rejects.toThrow("NEXT_NOT_FOUND");
    log.mockRestore();
  });

  it("lieu ou dates absents : forme invalide, 404", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcResults.public_site_plan = { name: "T", imagePath: null, markers: [] };
    await expect(loadPublicSchedule("t")).rejects.toThrow("NEXT_NOT_FOUND");
    log.mockRestore();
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
      ...HEAD,
      name: "Tournoi",
      imagePath: "abc/plan.png",
      markers: [
        { workshopId: "w1", number: 3, label: "Foot", locationLabel: "Terrain A", x: 0.1, y: 0.2 },
        { workshopId: "w2", number: 5, label: "Roller", locationLabel: null, x: 0.5, y: 0.6 },
      ],
    };
    const r = await loadPublicSchedule("t");
    expect(r.schedule?.version).toBe(2);
    expect(getPublicUrl).toHaveBeenCalledWith("abc/plan.png");
    expect(r.plan.imageUrl).toBe("https://files.test/abc/plan.png");
    expect(r.tournament).toEqual({ name: "Tournoi", slug: "t", ...HEAD });
    expect(r.plan.markers).toEqual([
      { workshopId: "w1", number: 3, label: "Foot (Terrain A)", x: 0.1, y: 0.2 },
      { workshopId: "w2", number: 5, label: "Roller", x: 0.5, y: 0.6 },
    ]);
  });

  it("plan sans image : imageUrl null", async () => {
    rpcResults.public_site_plan = { ...HEAD, name: "T", imagePath: null, markers: [] };
    expect((await loadPublicSchedule("t")).plan.imageUrl).toBeNull();
    expect(getPublicUrl).not.toHaveBeenCalled();
  });
});

describe("loadPublicStandingsSnapshot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcResults = {};
  });

  it("rien de publié : null", async () => {
    expect(await loadPublicStandingsSnapshot("t")).toBeNull();
  });

  it("instantané réduit au classement : rencontres de rotation seules, sans libellés ni horaires", async () => {
    rpcResults.public_schedule = {
      version: 1,
      publishedAt: "2026-12-01T10:00:00Z",
      snapshot: {
        ...snapshot,
        days: [{ dayIndex: 1, date: "2026-12-19", categoryIds: null, startTime: "09:00" }],
        rounds: [{ round: 1, dayIndex: 1, start: "2026-12-19T09:00:00+01:00", end: "2026-12-19T09:10:00+01:00" }],
        matches: [
          {
            phase: "rotation",
            round: 1,
            breakIndex: null,
            workshopId: "w1",
            workshopLabel: "Foot",
            categoryId: "c1",
            teams: [{ teamId: "a", position: 1, number: 1, name: "A", plannedAt: null }],
          },
          {
            phase: "rupture",
            round: null,
            breakIndex: 0,
            workshopId: "w2",
            workshopLabel: "Roller",
            categoryId: "c1",
            teams: [{ teamId: "a", position: 1, number: 1, name: "A", plannedAt: null }],
          },
        ],
        teams: [{ teamId: "a", number: 1, name: "A", categoryId: "c1" }],
        categories: [{ id: "c1", label: "U13" }],
      },
    };
    expect(await loadPublicStandingsSnapshot("t")).toEqual({
      days: [{ dayIndex: 1, categoryIds: null }],
      rounds: [{ round: 1, dayIndex: 1, end: "2026-12-19T09:10:00+01:00" }],
      matches: [{ phase: "rotation", round: 1, categoryId: "c1", teams: [{ teamId: "a" }] }],
      teams: [{ teamId: "a", number: 1, name: "A", categoryId: "c1" }],
      categories: [{ id: "c1", label: "U13" }],
    });
  });

  it("instantané illisible : null, journalisé", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcResults.public_schedule = { version: 1, publishedAt: "x", snapshot: { teams: 3 } };
    expect(await loadPublicStandingsSnapshot("t")).toBeNull();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

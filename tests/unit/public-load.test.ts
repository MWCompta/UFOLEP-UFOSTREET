import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
vi.mock("next/navigation", () => ({ notFound }));

let rpcResults: Record<string, unknown>;
let rpcErrors: Record<string, { message: string }> = {};
const getPublicUrl = vi.fn((path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }));
const supabase = {
  rpc: vi.fn(async (name: string) =>
    rpcErrors[name] ? { data: null, error: rpcErrors[name] } : { data: rpcResults[name] ?? null, error: null },
  ),
  storage: { from: () => ({ getPublicUrl }) },
};
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));

const { loadPublicNav, loadPublicSchedule } = await import("@/lib/schedule/public-load");
const { TournamentBar } = await import("@/components/public/TournamentBar");
const { renderToStaticMarkup } = await import("react-dom/server");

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
    rpcErrors = {};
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

describe("loadPublicNav (page du tournoi, inscription, haut des sous-pages) : jamais de 404", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcErrors = {};
    rpcResults = { public_site_plan: { ...HEAD, name: "Tournoi", imagePath: "abc/plan.png", markers: [] } };
  });

  it("RPC en erreur : pas d'exception, ni planning ni plan", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcErrors = { public_site_plan: { message: "boom" }, public_schedule: { message: "boom" } };
    const r = await loadPublicNav("t");
    expect(r).toEqual({ schedule: null, planImageUrl: null });
    expect(notFound).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("plan de forme invalide : pas de 404, plan absent, planning gardé", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcResults = { public_site_plan: { imagePath: 3 }, public_schedule: { version: 1, publishedAt: "2026-12-01T10:00:00Z", snapshot } };
    const r = await loadPublicNav("t");
    expect(r.planImageUrl).toBeNull();
    expect(r.schedule?.version).toBe(1);
    expect(notFound).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("planning publié et plan : les deux", async () => {
    rpcResults.public_schedule = { version: 1, publishedAt: "2026-12-01T10:00:00Z", snapshot };
    const r = await loadPublicNav("t");
    expect(r.schedule?.version).toBe(1);
    expect(r.planImageUrl).toBe("https://files.test/abc/plan.png");
  });

  it("TournamentBar, RPC en erreur : nom fourni par la page, rubriques sans Planning ni Plan du site", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpcErrors = { public_site_plan: { message: "boom" }, public_schedule: { message: "boom" } };
    const html = renderToStaticMarkup(await TournamentBar({ slug: "t", name: "Mon tournoi", current: null }));
    expect(html).toContain("Mon tournoi");
    expect(html).toContain("Le tournoi");
    expect(html).not.toContain("Planning");
    expect(html).not.toContain("Plan du site");
    expect(notFound).not.toHaveBeenCalled();
    log.mockRestore();
  });
});

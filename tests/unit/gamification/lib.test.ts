import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { computeGamification } from "@/domain/gamification/compute";
import type { GamificationState } from "@/domain/gamification/types";
import { readGamification } from "@/lib/gamification/fetch";
import { gamificationInput, gamificationSnapshot } from "@/lib/gamification/projection";
import { publicGamificationSchema, trophyRows } from "@/lib/gamification/schemas";
import { publishedScheduleSchema } from "@/lib/schedule/published";

type Reply = { data: unknown; error: { code?: string; message: string } | null };
const replies: Record<string, Reply> = {};
const reader = { rpc: vi.fn(async (name: string) => replies[name]) };
const admin = { rpc: vi.fn(async (): Promise<Reply> => replies.store_tournament_trophies) };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => reader }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: () => admin }));

const { storeTrophies } = await import("@/lib/gamification/store");

const full = {
  badges: [{ teamId: "A", previous: [10, 3, 1] }],
  scoredWorkshopIds: ["w1"],
  freeze: { teamIds: ["A", "B"] },
  checks: [{ dayIndex: 0, ok: true }],
  launchDelays: [{ dayIndex: 0, round: 1, seconds: 120 }],
  trophies: {
    teams: [{ teamId: "A", code: "meilleure_attaque", workshopId: "w1" }],
    collective: [{ code: "suspense", state: "won" }],
    rarity: { scope: "season", teams: 12, counts: { meilleure_attaque: 2 } },
  },
};

const entry = (kind: string, round: number | null, breakIndex: number | null, hour: number) => ({
  dayIndex: 0,
  kind,
  round,
  breakIndex,
  label: kind,
  start: `2027-06-05T${String(hour).padStart(2, "0")}:00:00+02:00`,
  end: `2027-06-05T${String(hour).padStart(2, "0")}:30:00+02:00`,
});

const match = (phase: "rotation" | "rupture", round: number | null, breakIndex: number | null) => ({
  phase,
  round,
  breakIndex,
  workshopId: "w1",
  workshopLabel: "Foot",
  locationLabel: "",
  groupId: "g1",
  teams: ["A", "B"].map((teamId, i) => ({ teamId, position: i, number: i + 1, name: teamId, plannedAt: null })),
});

const schedule = {
  version: 1,
  publishedAt: "2027-06-01T10:00:00Z",
  snapshot: {
    days: [{ dayIndex: 0, date: "2027-06-05", categoryIds: null }],
    timeline: [
      entry("round", 1, null, 9),
      entry("pause", null, 0, 10),
      entry("rupture", null, 1, 11),
      entry("round", 2, null, 12),
    ],
    matches: [match("rotation", 1, null), match("rupture", null, 1), match("rotation", 2, null)],
    workshops: [{ id: "w1", label: "Foot", locationLabel: "" }],
    teams: ["A", "B"].map((teamId, i) => ({ teamId, number: i + 1, name: teamId, categoryId: "c1" })),
    categories: [{ id: "c1", label: "Mixte", groupId: "g1" }],
    breaks: [
      { breakIndex: 0, kind: "pause", ruptureFormat: null, workshopId: null },
      { breakIndex: 1, kind: "rupture", ruptureFormat: "duels", workshopId: "w1" },
    ],
  },
};
const snapshot = publishedScheduleSchema.parse(schedule).snapshot;

const results = {
  results: [],
  story: [],
  teamStatus: { A: "present" as const, B: "present" as const },
  forfeitSince: {},
  draws: {},
  forfeits: [],
  classicWorkshopIds: [],
  tieBreakers: ["points" as const],
  bonus: {},
};

beforeEach(() => {
  vi.restoreAllMocks();
  reader.rpc.mockClear();
  admin.rpc.mockClear();
  replies.public_schedule = { data: schedule, error: null };
  replies.public_results = { data: results, error: null };
  replies.public_live = { data: null, error: null };
  replies.public_gamification = { data: { ...full, trophies: null }, error: null };
  replies.store_tournament_trophies = { data: null, error: null };
});

describe("publicGamificationSchema", () => {
  it("accepte la forme complète, freeze et trophies null", () => {
    expect(publicGamificationSchema.parse(full)).toEqual(full);
    expect(publicGamificationSchema.safeParse({ ...full, freeze: null, trophies: null }).success).toBe(true);
  });
});

describe("readGamification", () => {
  const client = (reply: Reply) => ({ rpc: async () => reply }) as unknown as SupabaseClient;

  it("réponse valide", async () => {
    await expect(readGamification(client({ data: full, error: null }), "t")).resolves.toEqual(full);
  });

  it("erreur RPC, réponse illisible ou exception : null, journalisé", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(readGamification(client({ data: null, error: { message: "boom" } }), "t")).resolves.toBeNull();
    await expect(readGamification(client({ data: { badges: 1 }, error: null }), "t")).resolves.toBeNull();
    const down = { rpc: async () => Promise.reject(new Error("réseau")) } as unknown as SupabaseClient;
    await expect(readGamification(down, "t")).resolves.toBeNull();
    expect(log).toHaveBeenCalledTimes(3);
  });

  it("tournoi non publié (null) : null sans journal", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(readGamification(client({ data: null, error: null }), "t")).resolves.toBeNull();
    expect(log).not.toHaveBeenCalled();
  });
});

describe("gamificationSnapshot", () => {
  it("ordre de la timeline, ruptures incluses, autres pauses exclues, débuts prévus", () => {
    const s = gamificationSnapshot(snapshot);
    expect(s.slots.map((x) => [x.kind, x.round, x.breakIndex, x.start])).toEqual([
      ["round", 1, null, "2027-06-05T09:00:00+02:00"],
      ["break", null, 1, "2027-06-05T11:00:00+02:00"],
      ["round", 2, null, "2027-06-05T12:00:00+02:00"],
    ]);
    expect(s.matches[1]).toEqual({
      phase: "rupture",
      round: null,
      breakIndex: 1,
      workshopId: "w1",
      groupId: "g1",
      teamIds: ["A", "B"],
    });
    expect(s.teams).toEqual([
      { teamId: "A", categoryId: "c1" },
      { teamId: "B", categoryId: "c1" },
    ]);
    expect(s.categories).toEqual([{ id: "c1", groupId: "g1" }]);
    expect(s.workshops).toEqual([{ id: "w1", label: "Foot" }]);
  });
});

describe("gamificationInput", () => {
  it("gamification null : presence null, tous_presents not_offered", () => {
    const input = gamificationInput({ snapshot, results, live: null, gamification: null, closed: false });
    expect(input).toMatchObject({ presence: null, scoredWorkshopIds: [], launchDelays: null, live: null });
    const state = computeGamification(input);
    expect(state.collective.find((c) => c.code === "tous_presents")?.state).toBe("not_offered");
  });

  it("gamification lue : présence, ateliers à score et retards relevés", () => {
    const gamification = publicGamificationSchema.parse(full);
    const input = gamificationInput({ snapshot, results, live: null, gamification, closed: true });
    expect(input).toMatchObject({
      presence: { freeze: full.freeze, checks: full.checks },
      scoredWorkshopIds: ["w1"],
      launchDelays: full.launchDelays,
      closed: true,
    });
  });
});

describe("trophyRows", () => {
  it("seuls les défis d'équipe acquis ; collectif pending → failed", () => {
    const state: GamificationState = {
      teams: {
        A: [
          { code: "serie", state: "won" },
          { code: "invaincus", state: "failed" },
          { code: "meilleure_attaque", workshopId: "w1", state: "won" },
        ],
        B: [{ code: "demarrage", state: "pending" }],
      },
      collective: [
        { code: "personne_banc", state: "pending" },
        { code: "zero_forfait", state: "won" },
        { code: "tous_presents", state: "not_offered" },
      ],
      progress: { played: 0, planned: 0 },
    };
    expect(trophyRows(state)).toEqual({
      teams: [
        { teamId: "A", code: "serie", workshopId: null },
        { teamId: "A", code: "meilleure_attaque", workshopId: "w1" },
      ],
      collective: [
        { code: "personne_banc", state: "failed" },
        { code: "zero_forfait", state: "won" },
        { code: "tous_presents", state: "not_offered" },
      ],
    });
  });
});

describe("storeTrophies", () => {
  const stored = () => (admin.rpc.mock.calls as unknown as [string, Record<string, unknown>][])[0];

  it("calcule tournoi clos et écrit avec le client de service", async () => {
    await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: true });
    const [name, args] = stored();
    expect(name).toBe("store_tournament_trophies");
    expect(args.p_tournament_id).toBe("T");
    const collective = args.p_collective as { code: string; state: string }[];
    expect(collective).toHaveLength(5);
    expect(collective.map((c) => c.state)).not.toContain("pending");
    // Acquis seulement si le calcul est fait tournoi clos (sinon « pending », écrit « failed »).
    expect(collective).toContainEqual({ code: "zero_forfait", state: "won" });
  });

  it("résultats saisis : les défis d'équipe acquis sont écrits", async () => {
    const won = (matchId: string, phase: "rotation" | "rupture", round: number | null, breakIndex: number | null) => ({
      matchId,
      phase,
      round,
      breakIndex,
      workshopId: "w1",
      groupId: "g1",
      updatedAt: "2027-06-05T13:00:00Z",
      teams: [
        { teamId: "A", score: 2, points: 4, outcome: "win", goalsFor: 2, goalsAgainst: 0, forfeit: false, card: null },
        { teamId: "B", score: 0, points: 1, outcome: "loss", goalsFor: 0, goalsAgainst: 2, forfeit: false, card: null },
      ],
    });
    replies.public_results = {
      data: {
        ...results,
        results: [won("m1", "rotation", 1, null), won("m2", "rupture", null, 1), won("m3", "rotation", 2, null)],
      },
      error: null,
    };
    await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: true });
    const teams = stored()[1].p_teams as { teamId: string; code: string; workshopId: string | null }[];
    expect(teams).toContainEqual({ teamId: "A", code: "serie", workshopId: null });
    expect(teams).toContainEqual({ teamId: "A", code: "meilleure_attaque", workshopId: "w1" });
    expect(teams.filter((t) => t.teamId === "B")).toEqual([]);
  });

  it("aucun planning publié : trophées vides", async () => {
    replies.public_schedule = { data: null, error: null };
    await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: true });
    expect(stored()[1]).toEqual({ p_tournament_id: "T", p_teams: [], p_collective: [] });
  });

  it.each(["public_schedule", "public_results", "public_live", "public_gamification"])(
    "%s illisible : rien n'est écrit",
    async (name) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      replies[name] = { data: null, error: { message: "boom" } };
      await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: false, code: "READ_ERROR" });
      expect(admin.rpc).not.toHaveBeenCalled();
    },
  );

  it("refus de la base : code rendu", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    replies.store_tournament_trophies = { data: null, error: { code: "P0001", message: "TROPHY_ARCHIVED" } };
    await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: false, code: "TROPHY_ARCHIVED" });
  });

  it("exception (réseau, configuration) : échec sans lever", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    reader.rpc.mockRejectedValueOnce(new Error("réseau"));
    await expect(storeTrophies("T", "slug")).resolves.toEqual({ ok: false, code: "inconnue" });
  });
});

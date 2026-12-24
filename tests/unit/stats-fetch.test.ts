import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REST_POINTS } from "@/domain/ranking/standings";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import { fetchSportStats } from "@/lib/stats/fetch";

type Res = { data: unknown; error: { message: string } | null };
const ok = (data: unknown): Res => ({ data, error: null });
const failed: Res = { data: null, error: { message: "boom" } };

// 3 équipes, tour 1 : t1–t2, t3 au repos ; tournoi daté dans le futur (repos pas encore « fini »).
const team = (n: number) => ({
  id: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId: "A",
  groupId: "A",
  status: "confirmed" as const,
});
const snapshot = buildSnapshot(
  {
    settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
    roundMinutes: 10,
    days: [
      {
        dayIndex: 1,
        date: "2099-06-20",
        startTime: "09:00",
        targetEndTime: null,
        roundCount: 1,
        categoryIds: null,
      },
    ],
    breaks: [],
    matches: [
      {
        phase: "rotation",
        round: 1,
        workshopId: "w1",
        groupId: "A",
        teams: [
          { teamId: "t1", position: 1 },
          { teamId: "t2", position: 2 },
        ],
      },
    ],
  },
  {
    tournament: {
      id: "x",
      name: "Tournoi",
      slug: "t",
      startsOn: "2099-06-20",
      endsOn: "2099-06-20",
    },
    teams: [1, 2, 3].map(team),
    workshops: [
      {
        id: "w1",
        label: "Atelier",
        locationLabel: "Terrain",
        ruleType: "versus",
        durationMinutes: 10,
        inRotation: true,
        isRupture: false,
        ruptureFormat: "together",
      },
    ],
    categories: [{ id: "A", label: "11-14 ans", sortOrder: 0 }],
    groups: [],
    generatedAt: "2099-06-14T07:00:00.000Z",
  },
);
snapshot.teams = [1, 2, 3].map((n) => ({
  teamId: `t${n}`,
  number: n,
  name: `Équipe ${n}`,
  categoryId: "A",
}));
const side = (teamId: string, gf: number, ga: number) => ({
  teamId,
  score: gf,
  points: gf > ga ? 4 : 1,
  outcome: gf > ga ? "win" : "loss",
  goalsFor: gf,
  goalsAgainst: ga,
  forfeit: false,
  card: null,
});
const results = {
  results: [
    {
      matchId: "m1",
      phase: "rotation",
      round: 1,
      breakIndex: null,
      workshopId: "w1",
      groupId: "A",
      updatedAt: "2099-06-20T09:05:00Z",
      teams: [side("t1", 3, 1), side("t2", 1, 3)],
    },
  ],
  story: [],
  teamStatus: { t1: "confirmed", t2: "confirmed", t3: "confirmed" },
  forfeitSince: {},
  draws: {},
  forfeits: [],
  classicWorkshopIds: [],
  tieBreakers: ["points"],
  bonus: {},
};
const families = [
  {
    workshopId: "w1",
    familyId: "classic",
    familyLabel: "Classique",
    familyOrder: 1,
    rule: { type: "versus", win: 4, draw: 2, loss: 1 },
  },
];

let rpc: Record<string, Res>;
let tournament: Res;
const query = {
  select: () => query,
  eq: () => query,
  neq: () => query,
  maybeSingle: async () => tournament,
};
const supabase = {
  rpc: async (name: string) => rpc[name],
  from: () => query,
} as unknown as SupabaseClient;

describe("fetchSportStats", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc = {
      public_schedule: ok({ version: 1, publishedAt: "x", snapshot }),
      public_results: ok(results),
      public_finals: ok(null),
      public_live: ok(null),
      public_workshop_families: ok(families),
    };
    tournament = ok({ finals: {} });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("lectures valides : statistiques calculées", async () => {
    const r = await fetchSportStats(supabase, "t", { closed: false });
    if (!r.ok) throw new Error(r.reason);
    expect(r.stats.teams.find((t) => t.teamId === "t1")?.radar).toEqual([
      { familyId: "classic", label: "Classique", value: 1 },
    ]);
  });

  it("aucun planning publié : no_schedule", async () => {
    rpc.public_schedule = ok(null);
    expect(await fetchSportStats(supabase, "t", { closed: false })).toEqual({
      ok: false,
      reason: "no_schedule",
    });
  });

  it.each([
    ["public_schedule", failed],
    ["public_results", failed],
    ["public_results", ok(null)],
    ["public_finals", failed],
    ["public_live", failed],
    ["public_workshop_families", failed],
    ["public_workshop_families", ok(null)],
    [
      "public_workshop_families",
      ok([{ workshopId: "w1", familyId: "classic", familyLabel: "Classique", familyOrder: 1, rule: "versus" }]),
    ],
  ])("%s en erreur ou illisible : read_error", async (name, res) => {
    rpc[name] = res;
    expect(await fetchSportStats(supabase, "t", { closed: false })).toEqual({
      ok: false,
      reason: "read_error",
    });
  });

  it("règle d'un atelier refusée par le barème : statistiques calculées quand même", async () => {
    rpc.public_workshop_families = ok([{ ...families[0], rule: { type: "inconnu" } }]);
    const r = await fetchSportStats(supabase, "t", { closed: false });
    if (!r.ok) throw new Error(r.reason);
    expect(r.stats.teams.find((t) => t.teamId === "t1")?.radar).toEqual([
      { familyId: "classic", label: "Classique", value: null },
    ]);
  });

  it("tournoi illisible : read_error", async () => {
    tournament = failed;
    expect(await fetchSportStats(supabase, "t", { closed: false })).toEqual({
      ok: false,
      reason: "read_error",
    });
  });

  it("closed : calcul à CLOSED_NOW (repos acquis quelle que soit l'heure) ; sinon heure du navigateur", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
    const pointsOf = async (closed: boolean) => {
      const r = await fetchSportStats(supabase, "t", { closed });
      if (!r.ok) throw new Error(r.reason);
      return r.stats.teams.find((t) => t.teamId === "t3")?.points;
    };
    expect(await pointsOf(true)).toBe(REST_POINTS);
    expect(await pointsOf(false)).toBe(0);
  });
});

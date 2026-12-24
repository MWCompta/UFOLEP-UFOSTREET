import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { REST_POINTS } from "@/domain/ranking/standings";
import { buildSnapshot } from "@/domain/schedule/snapshot";
import { closureWarnings, fetchClosure } from "@/lib/closure/fetch";

type Res = { data: unknown; error: { message: string } | null };
const ok = (data: unknown): Res => ({ data, error: null });
const failed: Res = { data: null, error: { message: "boom" } };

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

let rpc: Record<string, Res>;
let tournament: Res;
const query = { select: () => query, eq: () => query, neq: () => query, maybeSingle: async () => tournament };
const supabase = { rpc: async (name: string) => rpc[name], from: () => query } as unknown as SupabaseClient;

describe("fetchClosure", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc = {
      public_schedule: ok({ version: 1, publishedAt: "x", snapshot }),
      public_results: ok(results),
      public_finals: ok(null),
      public_live: ok(null),
    };
    tournament = ok({ finals: {} });
  });
  afterEach(() => vi.restoreAllMocks());

  it("lectures valides : résultats calculés", async () => {
    const r = await fetchClosure(supabase, "t");
    expect(r.ok && r.closure.units.map((u) => u.id)).toEqual(["A"]);
  });

  it("aucun planning publié : no_schedule", async () => {
    rpc.public_schedule = ok(null);
    expect(await fetchClosure(supabase, "t")).toEqual({ ok: false, reason: "no_schedule" });
  });

  it.each([
    ["public_schedule", failed],
    ["public_schedule", ok({ version: "x" })],
    ["public_results", failed],
    ["public_results", ok(null)],
    ["public_finals", failed],
    ["public_finals", ok({ seeding: 3 })],
    ["public_live", failed],
    ["public_live", ok({ state: null })],
  ])("%s en erreur ou illisible : read_error", async (name, res) => {
    rpc[name] = res;
    expect(await fetchClosure(supabase, "t")).toEqual({ ok: false, reason: "read_error" });
  });

  it("tournoi illisible : read_error", async () => {
    tournament = failed;
    expect(await fetchClosure(supabase, "t")).toEqual({ ok: false, reason: "read_error" });
  });
});

describe("fetchClosure — tournoi terminé", () => {
  // 3 équipes, tour 1 : t1–t2, t3 au repos ; tournoi daté dans le futur (repos pas encore « fini »).
  const team = (n: number) => ({ id: `t${n}`, number: n, name: `Équipe ${n}`, categoryId: "A", groupId: "A", status: "confirmed" as const });
  const restSnapshot = buildSnapshot(
    {
      settings: { scenario: "single_day", oddTeamMode: "bye", seed: 1 },
      roundMinutes: 10,
      days: [{ dayIndex: 1, date: "2099-06-20", startTime: "09:00", targetEndTime: null, roundCount: 1, categoryIds: null }],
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
      tournament: { id: "x", name: "Tournoi", slug: "t", startsOn: "2099-06-20", endsOn: "2099-06-20" },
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
  // L'instantané ne liste que les équipes des rencontres : t3 (au repos tout le tour) ajoutée.
  restSnapshot.teams = [1, 2, 3].map((n) => ({ teamId: `t${n}`, number: n, name: `Équipe ${n}`, categoryId: "A" }));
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
  const played = {
    matchId: "m1",
    phase: "rotation",
    round: 1,
    breakIndex: null,
    workshopId: "w1",
    groupId: "A",
    updatedAt: "2099-06-20T09:05:00Z",
    teams: [side("t1", 3, 1), side("t2", 1, 3)],
  };
  const pointsOf = async (closed: boolean) => {
    const r = await fetchClosure(supabase, "t", "none", { closed });
    if (!r.ok) throw new Error("lecture");
    return Object.fromEntries(r.closure.units[0].finalRows.map((row) => [row.teamId, row.points]));
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc = {
      public_schedule: ok({ version: 1, publishedAt: "x", snapshot: restSnapshot }),
      public_results: ok({
        ...results,
        results: [played],
        teamStatus: { t1: "confirmed", t2: "confirmed", t3: "confirmed" },
      }),
      public_finals: ok(null),
      public_live: ok(null),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("repos encore à venir : points de repos acquis, résultat stable quelle que soit l'heure", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
    const early = await pointsOf(true);
    expect(early.t3).toBe(REST_POINTS);
    vi.setSystemTime(new Date("2100-01-01T00:00:00Z"));
    expect(await pointsOf(true)).toEqual(early);
  });

  it("tournoi en cours (avertissement de fin) : heure du navigateur, repos à venir non compté", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
    expect((await pointsOf(false)).t3).toBe(0);
  });
});

describe("closureWarnings", () => {
  it("texte selon la raison", () => {
    expect(closureWarnings({ ok: false, reason: "no_schedule" })).toEqual([
      "Aucun planning publié : aucun résultat ne sera affiché.",
    ]);
    expect(closureWarnings({ ok: false, reason: "read_error" })).toEqual([
      "Impossible de vérifier les résultats pour le moment : vous pouvez terminer quand même ou réessayer.",
    ]);
  });

  it("résultats lus : ce qui manque par unité", () => {
    expect(closureWarnings({ ok: true, closure: { units: [], proposals: [], matches: [] } })).toEqual([]);
  });
});

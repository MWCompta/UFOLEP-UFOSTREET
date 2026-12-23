import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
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

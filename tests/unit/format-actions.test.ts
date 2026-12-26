import { beforeEach, describe, expect, it, vi } from "vitest";

// saveFormat (onglet Format) : le format est figé dès qu'une catégorie est qualifiée
// (final_brackets), contrôle côté serveur indépendant de l'affichage.

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
let brackets: Reply = { data: [], error: null };
const updates: unknown[] = [];

const supabase = {
  from: vi.fn((table: string) => {
    if (table === "final_brackets") {
      const chain = { select: () => chain, eq: () => chain, limit: async () => brackets };
      return chain;
    }
    if (table === "tournaments") {
      return {
        update: (values: unknown) => {
          updates.push(values);
          const chain = { eq: () => chain, select: async () => ({ data: [{ id: T }], error: null }) };
          return chain;
        },
      };
    }
    throw new Error(`Table inattendue : ${table}`);
  }),
};

class Redirect extends Error {}
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Redirect(url);
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => supabase }));
vi.mock("@/lib/tournaments/access", () => ({
  requireTournamentManager: vi.fn(async () => ({ tournament: { id: T, settings: {} } })),
}));

const T = "00000000-0000-4000-8000-000000000001";
const { saveFormat } = await import("@/app/(tournoi)/espace/tournois/[id]/format/actions");

function form(): FormData {
  const f = new FormData();
  const entries: [string, string][] = [
    ["id", T],
    ["finalsFormat", "semis"],
    ["qualifiers", ""],
    ["seeding", "ranking"],
    ["thirdPlace", "oui"],
    ["placementMatches", "non"],
    ["tieBreak", "sudden_death"],
    ["ruptures", "1"],
    ["storyChallenge", "oui"],
    ["coachCards", "oui"],
    ["forfeitPoints", "0"],
    ["forfeitScore", "3"],
    ["scoringBy", "scorers"],
    ["defaultDurationMinutes", "10"],
    ["tieBreakers", "points"],
  ];
  for (const key of ["main", "final"]) {
    entries.push([`tpl.${key}.0.label`, "Foot à 5"], [`tpl.${key}.0.minutes`, "6"], [`tpl.${key}.0.mode`, "score"]);
    entries.push([`tpl.${key}.0.workshopId`, ""]);
  }
  for (const [k, v] of entries) f.append(k, v);
  return f;
}

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof Redirect) return e.message;
    throw e;
  }
  throw new Error("redirection attendue");
}

beforeEach(() => {
  updates.length = 0;
  brackets = { data: [], error: null };
});

describe("saveFormat", () => {
  it("catégorie qualifiée (ligne final_brackets) : CATEGORY_QUALIFIED, rien n'est écrit", async () => {
    brackets = { data: [{ category_id: "00000000-0000-4000-8000-000000000002" }], error: null };
    expect(await redirectOf(saveFormat(form()))).toBe(`/espace/tournois/${T}/format?erreur=CATEGORY_QUALIFIED`);
    expect(updates).toEqual([]);
  });

  it("lecture des tableaux en échec : refusé (inconnue), rien n'est écrit", async () => {
    brackets = { data: null, error: { code: "42501", message: "denied" } };
    expect(await redirectOf(saveFormat(form()))).toBe(`/espace/tournois/${T}/format?erreur=inconnue`);
    expect(updates).toEqual([]);
  });
});

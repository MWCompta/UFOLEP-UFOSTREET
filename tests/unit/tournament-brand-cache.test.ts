import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

// `cache` de React n'est actif que dans un rendu serveur : simulé ici par une seule requête.
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: <T,>(fn: () => T) => {
    let value: { v: T } | null = null;
    return () => (value ??= { v: fn() }).v;
  },
}));

const { loadTournamentBrand, loadTournamentBrandBySlug } = await import("@/lib/brand/tournament-brand");

function client(row: { structure_logo_path: string | null; structure_name: string | null }) {
  const maybeSingle = vi.fn(async () => ({ data: row, error: null }));
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }));
  return { supabase: { from } as unknown as SupabaseClient, from };
}

describe("logo de structure : une lecture par tournoi et par requête", () => {
  it("layout et page (clients distincts) : une seule requête pour la même adresse", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://x.supabase.co");
    const a = client({ structure_logo_path: "t1/logo-1.png", structure_name: "MJC" });
    const b = client({ structure_logo_path: null, structure_name: null });
    const first = await loadTournamentBrandBySlug(a.supabase, "tournoi-a");
    const second = await loadTournamentBrandBySlug(b.supabase, "tournoi-a");
    expect(second).toBe(first);
    expect(first.structure).toEqual({
      url: "https://x.supabase.co/storage/v1/object/public/tournament-assets/t1/logo-1.png",
      alt: "MJC",
    });
    expect(a.from).toHaveBeenCalledTimes(1);
    expect(b.from).not.toHaveBeenCalled();
  });

  it("identifiant et adresse, ou deux tournois : lectures séparées", async () => {
    const c = client({ structure_logo_path: null, structure_name: null });
    await loadTournamentBrand(c.supabase, "tournoi-a");
    await loadTournamentBrandBySlug(c.supabase, "tournoi-b");
    expect(c.from).toHaveBeenCalledTimes(2);
  });
});

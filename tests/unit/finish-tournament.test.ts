import { beforeEach, describe, expect, it, vi } from "vitest";
import { finishWarnings, type ClosureUnit, type UnitGaps } from "@/lib/closure/results";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
let reply: Reply;
let status: string;
const update = vi.fn();
const manager = vi.fn(async (id: string) => ({ tournament: { id, slug: "rdv", status } }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
const revalidatePath = vi.fn();
const storeTrophies = vi.fn(async (): Promise<{ ok: true } | { ok: false; code: string }> => ({ ok: true }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/gamification/store", () => ({ storeTrophies }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager: manager }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: () => ({ update: (values: unknown) => (update(values), { eq: () => ({ select: async () => reply }) }) }),
  }),
}));

const { finishTournament, recomputeTrophies } = await import("@/app/(tournoi)/espace/tournois/[id]/actions");

const unit = (label: string, complete: boolean, gaps: Partial<UnitGaps> = {}): ClosureUnit => ({
  id: label,
  label,
  categoryIds: [label],
  complete,
  gaps: { missingMatches: 0, finals: "none", ...gaps },
  podium: [],
  finalRows: [],
});

describe("finishWarnings", () => {
  it("unités complètes : aucun avertissement", () => {
    expect(finishWarnings([unit("Mixte", true), unit("Féminine", true, { finals: "done" })])).toEqual([]);
  });

  it("rencontres sans résultat, au pluriel et au singulier", () => {
    expect(finishWarnings([unit("Mixte", false, { missingMatches: 3 })])).toEqual([
      "Mixte : 3 rencontres sans résultat",
    ]);
    expect(finishWarnings([unit("Mixte", false, { missingMatches: 1 })])).toEqual([
      "Mixte : 1 rencontre sans résultat",
    ]);
  });

  it("phase finale non terminée ou non qualifiée", () => {
    expect(finishWarnings([unit("Féminine", false, { finals: "in_progress" })])).toEqual([
      "Féminine : phase finale non terminée",
    ]);
    expect(finishWarnings([unit("Féminine", false, { finals: "not_qualified" })])).toEqual([
      "Féminine : phase finale non qualifiée",
    ]);
  });

  it("les deux manques d'une unité, dans l'ordre des unités", () => {
    expect(
      finishWarnings([
        unit("Mixte", false, { missingMatches: 2, finals: "not_qualified" }),
        unit("Féminine", false, { finals: "in_progress" }),
      ]),
    ).toEqual([
      "Mixte : 2 rencontres sans résultat",
      "Mixte : phase finale non qualifiée",
      "Féminine : phase finale non terminée",
    ]);
  });

  it("unité sans aucune rencontre : nommée", () => {
    expect(finishWarnings([unit("U15", false)])).toEqual(["U15 : aucune rencontre"]);
  });
});

describe("finishTournament", () => {
  const id = "00000000-0000-4000-8000-000000000001";

  beforeEach(() => {
    vi.clearAllMocks();
    status = "in_progress";
    reply = { data: [{ id }], error: null };
  });

  it("passe le tournoi à « finished » puis redirige vers les résultats", async () => {
    await expect(finishTournament(id)).rejects.toThrow(`REDIRECT /espace/tournois/${id}/resultats`);
    expect(manager).toHaveBeenCalledWith(id);
    expect(update).toHaveBeenCalledWith({ status: "finished" });
    expect(revalidatePath).toHaveBeenCalledWith("/espace/tournois", "layout");
  });

  it("tournoi pas en cours : refusé sans écriture", async () => {
    status = "registration_open";
    await expect(finishTournament(id)).resolves.toMatchObject({ ok: false, code: "INVALID_STATUS_TRANSITION" });
    expect(update).not.toHaveBeenCalled();
    expect(storeTrophies).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("enregistre les trophées avant de terminer", async () => {
    await expect(finishTournament(id)).rejects.toThrow("REDIRECT");
    expect(storeTrophies).toHaveBeenCalledWith(id, "rdv");
    expect(storeTrophies.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]);
  });

  it("trophées non enregistrés : TROPHIES_FAILED, statut inchangé", async () => {
    storeTrophies.mockResolvedValueOnce({ ok: false, code: "READ_ERROR" });
    await expect(finishTournament(id)).resolves.toEqual({
      ok: false,
      code: "TROPHIES_FAILED",
      message: "Les trophées n'ont pas pu être enregistrés : le tournoi n'est pas terminé. Réessayez.",
    });
    expect(update).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("aucune ligne modifiée : FORBIDDEN", async () => {
    reply = { data: [], error: null };
    await expect(finishTournament(id)).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("erreur de la base : code rendu", async () => {
    reply = { data: null, error: { code: "42501", message: "permission denied" } };
    await expect(finishTournament(id)).resolves.toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

describe("recomputeTrophies", () => {
  const id = "00000000-0000-4000-8000-000000000001";

  beforeEach(() => {
    vi.clearAllMocks();
    status = "finished";
  });

  it("tournoi terminé : droits contrôlés puis trophées réenregistrés", async () => {
    await expect(recomputeTrophies(id)).resolves.toEqual({ ok: true });
    expect(manager).toHaveBeenCalledWith(id);
    expect(storeTrophies).toHaveBeenCalledWith(id, "rdv");
  });

  it.each([
    ["in_progress", "INVALID_STATUS"],
    ["archived", "ARCHIVED"],
  ])("tournoi %s : refusé (%s)", async (current, code) => {
    status = current;
    await expect(recomputeTrophies(id)).resolves.toMatchObject({ ok: false, code });
    expect(storeTrophies).not.toHaveBeenCalled();
  });

  it("écriture en échec : message propre au recalcul", async () => {
    storeTrophies.mockResolvedValueOnce({ ok: false, code: "inconnue" });
    await expect(recomputeTrophies(id)).resolves.toEqual({
      ok: false,
      code: "TROPHIES_RECOMPUTE_FAILED",
      message: "Les trophées n'ont pas pu être enregistrés. Réessayez.",
    });
  });
});

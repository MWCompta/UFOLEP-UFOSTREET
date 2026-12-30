import { beforeEach, describe, expect, it, vi } from "vitest";

type DbError = { code?: string; message?: string } | null;
const id = "00000000-0000-4000-8000-000000000001";

let reply: { data: { id: string }[] | null; error: DbError };
const del = vi.fn();
const list = vi.fn();
const remove = vi.fn();
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/tournaments/access", () => ({
  requireTournamentManager: async () => ({ tournament: { id, slug: "rdv-nancy", name: "RDV Nancy", status: "draft" } }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: (table: string) => ({ delete: () => (del(table), { eq: () => ({ select: async () => reply }) }) }),
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminSupabase: () => ({ storage: { from: () => ({ list, remove }) } }),
}));

const { deleteTournament } = await import("@/app/(tournoi)/espace/tournois/[id]/actions");

describe("deleteTournament", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reply = { data: [{ id }], error: null };
    list.mockResolvedValue({ data: [{ name: "logo-1.png" }, { name: "affiche-2.webp" }], error: null });
    remove.mockResolvedValue({ data: [], error: null });
  });

  it("nom différent : message, aucune suppression", async () => {
    expect(await deleteTournament(id, "RDV Metz")).toEqual({ ok: false, message: "Le nom saisi ne correspond pas." });
    expect(del).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("nom retapé avec une autre casse (clavier de téléphone) : suppression faite", async () => {
    await expect(deleteTournament(id, "rdv nancy")).rejects.toThrow("REDIRECT /espace?supprime=1");
    expect(del).toHaveBeenCalledWith("tournaments");
  });

  it("tournoi commencé entre-temps : message français, aucun fichier supprimé", async () => {
    reply = { data: null, error: { code: "P0001", message: "TOURNAMENT_STARTED" } };
    expect(await deleteTournament(id, "RDV Nancy")).toEqual({
      ok: false,
      message: "Ce tournoi a commencé : il ne peut plus être supprimé. Vous pouvez l'archiver.",
    });
    expect(list).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it("aucune ligne supprimée : refus, aucun fichier supprimé", async () => {
    reply = { data: [], error: null };
    expect(await deleteTournament(id, "RDV Nancy")).toEqual({ ok: false, message: "Action non autorisée." });
    expect(remove).not.toHaveBeenCalled();
  });

  it("succès : fichiers du dossier supprimés, pages revalidées, redirection", async () => {
    await expect(deleteTournament(id, "  RDV Nancy ")).rejects.toThrow("REDIRECT /espace?supprime=1");
    expect(del).toHaveBeenCalledWith("tournaments");
    expect(list).toHaveBeenCalledWith(id, { limit: 1000 });
    expect(remove).toHaveBeenCalledWith([`${id}/logo-1.png`, `${id}/affiche-2.webp`]);
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/espace/tournois", "layout");
  });

  it("échec du stockage : journalisé, la suppression aboutit quand même", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    remove.mockRejectedValue(new Error("réseau"));
    await expect(deleteTournament(id, "RDV Nancy")).rejects.toThrow("REDIRECT /espace?supprime=1");
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

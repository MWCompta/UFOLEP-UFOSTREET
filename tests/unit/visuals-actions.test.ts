import { beforeEach, describe, expect, it, vi } from "vitest";

type DbError = { code?: string; message?: string } | null;
const id = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";

let tournament: Record<string, unknown>;
let rpcError: DbError;
let duplicated: string;
let sourceRow: Record<string, unknown> | null;
let copyError: DbError;
const rpc = vi.fn(async (name: string, params: Record<string, unknown>) =>
  name === "duplicate_tournament" ? { data: duplicated, error: null } : { data: params && null, error: rpcError },
);
const remove = vi.fn(async (paths: string[]) => ({ data: paths, error: null }));
const copy = vi.fn(async (from: string, to: string) => ({ data: { path: to || from }, error: copyError }));
const revalidatePath = vi.fn();
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: sourceRow, error: null }) };

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth/session", () => ({ getSessionUser: async () => ({ id: "u", roles: [] }) }));
vi.mock("@/lib/tournaments/access", () => ({
  requireTournamentManager: async () => ({ tournament }),
  managedCommitteeIds: () => [],
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({ rpc, from: () => query, storage: { from: () => ({ remove, copy }) } }),
}));

const { saveStructure, savePoster } = await import("@/app/(tournoi)/espace/tournois/[id]/visuals-actions");
const { duplicateTournament } = await import("@/app/(site)/espace/tournois/actions");

describe("saveStructure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcError = null;
    tournament = {
      id,
      slug: "ufostreet-nancy",
      status: "registration_open",
      structureLogoPath: `${id}/logo-1.png`,
      structureName: "Ancienne",
      posterImagePath: null,
      posterPdfPath: null,
    };
  });

  it("chemin d'un autre tournoi : message, sans appel à la base", async () => {
    const r = await saveStructure(id, { logoPath: `${other}/logo-2.png`, name: null });
    expect(r).toEqual({ ok: false, message: expect.stringMatching(/n'appartient pas à ce tournoi/) });
    expect(rpc).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("succès : fonction appelée, ancien logo supprimé, pages revalidées", async () => {
    const r = await saveStructure(id, { logoPath: `${id}/logo-2.png`, name: "  Ligue 54  " });
    expect(r).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("set_tournament_structure", {
      p_tournament_id: id,
      p_logo_path: `${id}/logo-2.png`,
      p_name: "Ligue 54",
    });
    expect(remove).toHaveBeenCalledWith([`${id}/logo-1.png`]);
    expect(revalidatePath).toHaveBeenCalledWith("/t/ufostreet-nancy", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  it("nom seul (logo inchangé) : rien n'est supprimé", async () => {
    const r = await saveStructure(id, { logoPath: `${id}/logo-1.png`, name: "" });
    expect(r).toEqual({ ok: true });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_name: null });
    expect(remove).not.toHaveBeenCalled();
  });

  it("nom de plus de 120 caractères : refusé sans appel", async () => {
    const r = await saveStructure(id, { logoPath: null, name: "x".repeat(121) });
    expect(r.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("tournoi archivé (TOURNAMENT_ARCHIVED) : message français, rien supprimé", async () => {
    rpcError = { code: "P0001", message: "TOURNAMENT_ARCHIVED" };
    const r = await saveStructure(id, { logoPath: `${id}/logo-2.png`, name: null });
    expect(r).toEqual({ ok: false, message: expect.stringMatching(/archivé/) });
    expect(remove).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("savePoster", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcError = null;
    tournament = {
      id,
      slug: "ufostreet-nancy",
      status: "draft",
      structureLogoPath: null,
      structureName: null,
      posterImagePath: `${id}/affiche-1.webp`,
      posterPdfPath: `${id}/affiche-1.pdf`,
    };
  });

  it("PDF sans image : refusé sans appel", async () => {
    const r = await savePoster(id, { imagePath: null, pdfPath: `${id}/affiche-2.pdf` });
    expect(r.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("chemin d'un autre tournoi : refusé sans appel", async () => {
    const r = await savePoster(id, { imagePath: `${other}/affiche-2.webp`, pdfPath: null });
    expect(r.ok).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("remplacement : fonction appelée, anciens image et PDF supprimés", async () => {
    const r = await savePoster(id, { imagePath: `${id}/affiche-2.webp`, pdfPath: null });
    expect(r).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("set_tournament_poster", {
      p_tournament_id: id,
      p_image_path: `${id}/affiche-2.webp`,
      p_pdf_path: null,
    });
    expect(remove).toHaveBeenCalledWith([`${id}/affiche-1.webp`, `${id}/affiche-1.pdf`]);
  });

  it("retrait : tout est effacé", async () => {
    expect(await savePoster(id, { imagePath: null, pdfPath: null })).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith([`${id}/affiche-1.webp`, `${id}/affiche-1.pdf`]);
  });

  it("erreur inconnue de la base : message générique", async () => {
    rpcError = { code: "XX000", message: "boom" };
    const r = await savePoster(id, { imagePath: `${id}/affiche-2.webp`, pdfPath: null });
    expect(r).toEqual({ ok: false, message: expect.any(String) });
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("duplication : logo de structure recopié", () => {
  const form = () => {
    const f = new FormData();
    f.set("sourceId", other);
    f.set("name", "Tournoi copié");
    f.set("startsOn", "2027-06-01");
    f.set("endsOn", "2027-06-01");
    return f;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    rpcError = null;
    copyError = null;
    duplicated = id;
    sourceRow = { structure_logo_path: `${other}/logo-1.png`, structure_name: "Ligue 54" };
    tournament = { id, slug: "copie", status: "draft", structureLogoPath: null, posterImagePath: null, posterPdfPath: null };
  });

  it("fichier copié dans le dossier du nouveau tournoi puis enregistré", async () => {
    await expect(duplicateTournament(form())).rejects.toThrow(`REDIRECT /espace/tournois/${id}/infos`);
    expect(copy).toHaveBeenCalledWith(`${other}/logo-1.png`, expect.stringMatching(new RegExp(`^${id}/logo-\\d+\\.png$`)));
    const to = copy.mock.calls[0][1];
    expect(rpc).toHaveBeenCalledWith("set_tournament_structure", { p_tournament_id: id, p_logo_path: to, p_name: "Ligue 54" });
  });

  it("source sans logo : rien n'est copié", async () => {
    sourceRow = { structure_logo_path: null, structure_name: null };
    await expect(duplicateTournament(form())).rejects.toThrow(`REDIRECT /espace/tournois/${id}/infos`);
    expect(copy).not.toHaveBeenCalled();
  });

  it("copie impossible : tournoi dupliqué sans logo, avec un message", async () => {
    copyError = { message: "not found" };
    await expect(duplicateTournament(form())).rejects.toThrow(
      `REDIRECT /espace/tournois/${id}/infos?erreur=LOGO_COPY_FAILED`,
    );
    expect(rpc).not.toHaveBeenCalledWith("set_tournament_structure", expect.anything());
  });

  it("enregistrement refusé : fichier copié effacé, message", async () => {
    rpcError = { code: "P0001", message: "FORBIDDEN" };
    await expect(duplicateTournament(form())).rejects.toThrow("erreur=LOGO_COPY_FAILED");
    expect(remove).toHaveBeenCalledWith([copy.mock.calls[0][1]]);
  });
});

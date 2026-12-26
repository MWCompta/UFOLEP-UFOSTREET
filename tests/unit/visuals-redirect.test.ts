import { beforeEach, describe, expect, it, vi } from "vitest";

// Envoi vers le bucket simulé : chaque envoi réussit, les effacements sont observés.
const upload = vi.fn(async () => ({ error: null }));
const remove = vi.fn(async () => ({ error: null }));
vi.mock("@/lib/supabase/browser", () => ({
  createBrowserSupabase: () => ({ storage: { from: () => ({ upload, remove }) } }),
}));
// Pas de canvas dans node : la préparation du logo rend un WebP factice.
vi.mock("@/lib/visuals/prepare", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/visuals/prepare")>()),
  prepareLogo: vi.fn(async () => new Blob(["logo"], { type: "image/webp" })),
}));
const saveStructure = vi.fn();
const savePoster = vi.fn();
vi.mock("@/app/(tournoi)/espace/tournois/[id]/visuals-actions", () => ({ saveStructure, savePoster }));
vi.mock("@/app/(site)/espace/tournois/actions", () => ({ createTournament: vi.fn() }));

const { redirect } = await import("next/navigation");
const { uploadAndSave } = await import("@/components/visuals/VisualsEditor");
const { sendVisuals } = await import("@/components/espace/CreateTournamentForm");

const ID = "00000000-0000-4000-8000-000000000001";
const logo = () => new File(["png"], "logo.png", { type: "image/png" });

/** Erreur lancée par `redirect()` (session expirée côté action serveur). */
function redirectError(): unknown {
  try {
    redirect("/connexion");
  } catch (e) {
    return e;
  }
  throw new Error("redirect() aurait dû lancer");
}

beforeEach(() => {
  upload.mockClear();
  remove.mockClear();
  saveStructure.mockReset();
  savePoster.mockReset();
});

describe("redirection de Next pendant l'enregistrement d'un visuel", () => {
  it("uploadAndSave : relance la redirection, après avoir effacé le fichier envoyé", async () => {
    const e = redirectError();
    await expect(uploadAndSave(ID, "logo", logo(), () => Promise.reject(e))).rejects.toBe(e);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([expect.stringMatching(new RegExp(`^${ID}/`))]);
  });

  it("uploadAndSave : autre erreur → message d'échec, fichier effacé", async () => {
    const r = await uploadAndSave(ID, "logo", logo(), () => Promise.reject(new Error("réseau")));
    expect(r).toEqual({ ok: false, message: "Enregistrement impossible, réessayez." });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("sendVisuals (création) : relance la redirection au lieu de signaler un échec ; logo effacé", async () => {
    const e = redirectError();
    saveStructure.mockRejectedValue(e);
    await expect(sendVisuals(ID, { logo: logo(), poster: null, structureName: "MJC" })).rejects.toBe(e);
    expect(remove).toHaveBeenCalledWith([expect.stringMatching(new RegExp(`^${ID}/`))]);
  });

  it("sendVisuals : enregistrement refusé → false, logo effacé", async () => {
    saveStructure.mockResolvedValue({ ok: false, message: "Refusé" });
    expect(await sendVisuals(ID, { logo: logo(), poster: null, structureName: "" })).toBe(false);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

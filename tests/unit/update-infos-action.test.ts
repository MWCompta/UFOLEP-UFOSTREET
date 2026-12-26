import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/domain/tournament/settings";

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
let reply: Reply;
let tournament: Record<string, unknown>;
const update = vi.fn();
const manager = vi.fn(async () => ({ tournament }));
const redirect = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/tournaments/access", () => ({ requireTournamentManager: manager }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: () => ({ update: (values: unknown) => (update(values), { eq: () => ({ select: async () => reply }) }) }),
  }),
}));

const { updateTournamentInfos } = await import("@/app/(tournoi)/espace/tournois/[id]/actions");

const id = "00000000-0000-4000-8000-000000000001";
const back = `/espace/tournois/${id}/infos`;

function form(extra: Record<string, string> = {}) {
  const f = new FormData();
  const fields = {
    id,
    name: "Tournoi de test",
    eventType: "rdv",
    startsOn: "2026-06-01",
    endsOn: "2026-06-01",
    location: "Nancy",
    description: "",
    ...extra,
  };
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

describe("updateTournamentInfos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reply = { data: [{ id }], error: null };
    tournament = {
      id,
      status: "finished",
      settings: { ...defaultSettings("rdv"), nationalQualifier: true },
      settingsValid: true,
    };
  });

  it("tournoi archivé : refusé (ARCHIVED) sans écriture", async () => {
    tournament.status = "archived";
    await expect(updateTournamentInfos(form({ nationalQualifier: "non" }))).rejects.toThrow(
      `REDIRECT ${back}?erreur=ARCHIVED`,
    );
    expect(update).not.toHaveBeenCalled();
  });

  it("réponse « qualifiant » inchangée : réglages non réécrits", async () => {
    await expect(updateTournamentInfos(form({ nationalQualifier: "oui" }))).rejects.toThrow(`REDIRECT ${back}?ok=1`);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).not.toHaveProperty("settings");
  });

  it("réponse absente : réglages non réécrits", async () => {
    await expect(updateTournamentInfos(form())).rejects.toThrow(`REDIRECT ${back}?ok=1`);
    expect(update.mock.calls[0][0]).not.toHaveProperty("settings");
  });

  it("réponse changée : seule la clé change dans les réglages", async () => {
    await expect(updateTournamentInfos(form({ nationalQualifier: "non" }))).rejects.toThrow(`REDIRECT ${back}?ok=1`);
    expect(update.mock.calls[0][0]).toMatchObject({
      name: "Tournoi de test",
      settings: { ...(tournament.settings as object), nationalQualifier: false },
    });
  });

  it("réponse changée mais réglages stockés illisibles : refusé sans écriture", async () => {
    tournament.settingsValid = false;
    await expect(updateTournamentInfos(form({ nationalQualifier: "non" }))).rejects.toThrow(
      `REDIRECT ${back}?erreur=STORED_SETTINGS_INVALID`,
    );
    expect(update).not.toHaveBeenCalled();
  });
});

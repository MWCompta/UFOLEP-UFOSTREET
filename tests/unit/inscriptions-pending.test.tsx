import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "@/domain/tournament/settings";

let pendingReply: { data: unknown; error: { message: string } | null };
const id = "00000000-0000-4000-8000-000000000001";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/espace/PublicLink", () => ({ PublicLink: () => null }));
vi.mock("@/lib/loyalty/badges", async (orig) => ({
  ...(await orig<typeof import("@/lib/loyalty/badges")>()),
  readPlayerBadges: async () => new Map(),
}));
vi.mock("@/app/(tournoi)/espace/tournois/[id]/inscriptions/actions", () => ({ saveRegistration: vi.fn() }));
vi.mock("@/lib/tournaments/access", () => ({
  requireTournamentManager: async () => ({
    tournament: { id, slug: "t", status: "registration_open", settings: defaultSettings("rdv") },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    from: () => {
      // Liste des équipes en attente (…order) ou compteur (…eq.eq) : même chaîne.
      const chain = {
        select: () => chain,
        eq: (_c: string, v: string) => (v === "confirmed" || v === "waitlisted" ? { count: 2, error: null } : chain),
        order: async () => pendingReply,
      };
      return chain;
    },
  }),
}));

const { default: InscriptionsPage } = await import("@/app/(tournoi)/espace/tournois/[id]/inscriptions/page");

const render = async () =>
  renderToStaticMarkup(await InscriptionsPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));

describe("onglet Inscriptions : équipes en attente", () => {
  beforeEach(() => {
    pendingReply = { data: [], error: null };
  });

  it("liste vide : « Aucune inscription en attente. », compteur 0", async () => {
    const html = await render();
    expect(html).toContain("Aucune inscription en attente.");
    expect(html).toMatch(/<p class="font-heading text-2xl">0<\/p><p class="text-sm">En attente/);
  });

  it("lecture en erreur : alerte, pas de faux 0", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    pendingReply = { data: null, error: { message: "boom" } };
    const html = await render();
    expect(html).toMatch(/role="alert"[^>]*>La liste des inscriptions en attente ne peut pas être chargée\.</);
    expect(html).not.toContain("Aucune inscription en attente.");
    expect(html).toMatch(/<p class="font-heading text-2xl">—<\/p><p class="text-sm">En attente/);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

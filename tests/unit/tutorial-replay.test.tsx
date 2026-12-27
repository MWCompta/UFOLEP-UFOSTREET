import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ReplayTours } from "@/components/tutorial/ReplayTours";
import type { AppRole, SessionUser } from "@/lib/auth/session-model";

const db = vi.hoisted(() => ({ tournament: null as { id: string } | null }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => {
    const query = {
      select: () => query,
      order: () => query,
      limit: () => query,
      in: () => query,
      maybeSingle: async () => ({ data: db.tournament }),
    };
    return { from: () => query };
  },
}));

const user = (role: AppRole, committeeId: string | null): SessionUser => ({
  id: "u",
  email: "u@example.org",
  firstName: null,
  lastName: null,
  roles: [{ role, committeeId, tournamentId: null }],
});

const render = async (u: SessionUser) => renderToStaticMarkup(await ReplayTours({ user: u }));

describe("ReplayTours", () => {
  beforeEach(() => {
    db.tournament = null;
  });

  it("responsable de comité sans droit de créer un tournoi : « premier tournoi » absent", async () => {
    const html = await render(user("committee_manager", "c1"));
    expect(html).toContain("Revoir la découverte");
    expect(html).not.toContain("Revoir le premier tournoi");
    expect(html).not.toContain("Créez");
  });

  it("chargé de tournoi sans tournoi : bouton désactivé et explication", async () => {
    const html = await render(user("tournament_manager", "c1"));
    expect(html).toContain("Revoir le premier tournoi");
    expect(html).toContain("disabled");
    expect(html).toContain("Créez d&#x27;abord un tournoi.");
  });

  it("chargé de tournoi avec un tournoi : lien de rejeu", async () => {
    db.tournament = { id: "t1" };
    const html = await render(user("tournament_manager", "c1"));
    expect(html).toContain('href="/espace/tournois/t1/infos?visite=premier_tournoi"');
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/(site)/espace/tournois/actions", () => ({ createTournament: vi.fn() }));
vi.mock("@/app/(tournoi)/espace/tournois/[id]/visuals-actions", () => ({ saveStructure: vi.fn(), savePoster: vi.fn() }));
vi.mock("@/lib/supabase/browser", () => ({ createBrowserSupabase: vi.fn() }));

const { CreateTournamentForm } = await import("@/components/espace/CreateTournamentForm");

const committee = { id: "00000000-0000-4000-8000-000000000054", code: "54", name: "Meurthe-et-Moselle" };

describe("formulaire de création de tournoi", () => {
  const html = renderToStaticMarkup(<CreateTournamentForm committees={[committee]} />);

  it("4 blocs numérotés : L'événement, Dates et lieu, Visuels, Finale nationale", () => {
    for (const title of ["L&#x27;événement", "Dates et lieu", "Visuels", "Finale nationale"]) {
      expect(html).toMatch(new RegExp(`<h2[^>]*>${title}`));
    }
    for (const n of ["01", "02", "03", "04"]) expect(html).toContain(`>${n}</span>`);
  });

  it("type d'événement en 4 boutons radio, « Événement UFOSTREET » coché par défaut", () => {
    const radios = html.match(/<input[^>]*type="radio"[^>]*name="eventType"[^>]*>/g) ?? [];
    expect(radios).toHaveLength(4);
    expect(radios.filter((r) => r.includes("checked"))).toEqual([expect.stringContaining('value="rdv"')]);
    for (const label of ["Événement UFOSTREET", "Finale départementale", "Finale régionale", "Autre"]) {
      expect(html).toContain(label);
    }
  });

  it("type d'événement : carte cochée visible en contraste élevé", () => {
    const cards = html.match(/<input[^>]*name="eventType"[^>]*\/><span class="([^"]+)"/g) ?? [];
    expect(cards).toHaveLength(4);
    for (const c of cards) expect(c).toContain("forced-colors:peer-checked:bg-[Highlight]");
  });

  it("question « Finale nationale » obligatoire, sans réponse cochée ; aperçu en direct", () => {
    const answers = html.match(/<input[^>]*name="nationalQualifier"[^>]*>/g) ?? [];
    expect(answers).toHaveLength(2);
    for (const a of answers) {
      expect(a).toContain("required");
      expect(a).not.toContain("checked");
    }
    expect(html).toContain("Aperçu dans la liste");
    expect(html).toContain("Nom de la structure");
  });

  it("un seul comité : champ caché ; plusieurs : liste", () => {
    expect(html).toContain(`type="hidden" name="committeeId" value="${committee.id}"`);
    const many = renderToStaticMarkup(
      <CreateTournamentForm committees={[committee, { ...committee, id: "00000000-0000-4000-8000-000000000057", code: "57" }]} />,
    );
    expect(many).toMatch(/<select[^>]*name="committeeId"/);
  });
});
